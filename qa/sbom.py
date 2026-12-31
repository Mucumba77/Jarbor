"""Reproduce the server CycloneDX inventory offline. Run after building the JAR and web/dist.

JAR hashes refer to the exact nested archives. npm hashes refer to locked tarballs,
not individual minified JS segments. The flat inventory does not infer a Maven graph,
include runtime/installer distributions or claim to discover every shaded component.
"""
import argparse
import base64
import hashlib
import io
import json
import os
from pathlib import Path
from urllib.parse import quote
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / "web"
JAR = ROOT / "target/depot.jar"
OUTPUT = ROOT / "docs/Jarbor-4.0-SBOM.cdx.json"


def require(condition, message):
    if not condition:
        raise ValueError(message)


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def coordinates(archive):
    for path in archive.namelist():
        if path.startswith("META-INF/maven/") and path.endswith("/pom.properties"):
            lines = archive.read(path).decode("latin1").splitlines()
            fields = dict(line.split("=", 1) for line in lines if "=" in line and not line.startswith("#"))
            yield fields["groupId"], fields["artifactId"], fields["version"]


def component(package, group, name, version, kind="library"):
    prefix = quote(group, safe="") + "/" if group else ""
    purl = f"pkg:{package}/{prefix}{quote(name, safe='')}@{quote(version, safe='')}"
    result = {"type": kind, "bom-ref": purl, "name": name, "version": version, "purl": purl}
    if group:
        result["group"] = group
    return result


def maven_components(server, repository):
    libraries = {}
    unknown = {}
    for path in server.namelist():
        if not path.startswith("BOOT-INF/lib/") or not path.endswith(".jar"):
            continue
        data = server.read(path)
        name = Path(path).name
        require(name not in libraries, f"Duplicate nested library {name}")
        with ZipFile(io.BytesIO(data)) as jar:
            ids = list(coordinates(jar))
            own = [c for c in ids if name == f"{c[1]}-{c[2]}.jar"]
            require(len(own) <= 1, f"Ambiguous coordinates in {name}")
            if not own:
                # Spring Boot copies its jarmode helper out of loader-tools.
                if name.startswith("spring-boot-jarmode-tools-"):
                    version = name.removeprefix("spring-boot-jarmode-tools-").removesuffix(".jar")
                    tool = repository / "org/springframework/boot/spring-boot-loader-tools" / version
                    with ZipFile(tool / f"spring-boot-loader-tools-{version}.jar") as loader:
                        require(loader.read("META-INF/jarmode/spring-boot-jarmode-tools.jar") == data, name)
                    own.append(("org.springframework.boot", "spring-boot-jarmode-tools", version))
                else:
                    unknown[name] = own
            nested = [component("maven", *c) for c in sorted(ids) if c not in own]
        libraries[name] = (own, sha256(data), path, nested)

    # Many Gradle-built JARs lack pom.properties. Only accept byte-identical
    # Maven cache entries with a matching group/artifact/version layout.
    for directory, _, filenames in os.walk(repository):
        for name in unknown.keys() & set(filenames):
            folder = Path(directory)
            parts = folder.relative_to(repository).parts
            if len(parts) < 3 or name != f"{parts[-2]}-{parts[-1]}.jar":
                continue
            if sha256((folder / name).read_bytes()) == libraries[name][1]:
                unknown[name].append((".".join(parts[:-2]), parts[-2], parts[-1]))
    require(libraries, "Empty BOOT-INF/lib")
    for name, (matching, digest, path, nested) in libraries.items():
        require(len(matching) == 1, f"Expected exactly one local Maven match for {name}: {matching}")
        item = component("maven", *matching[0])
        item["hashes"] = [{"alg": "SHA-256", "content": digest}]
        item["properties"] = [{"name": "jarbor:archive:path", "value": path}]
        if nested:
            for child in nested:
                # Shaded copies may also occur as standalone dependencies.
                child["bom-ref"] = path + "!/" + child["purl"]
                child["properties"] = [{"name": "jarbor:maven:evidence", "value": "embedded pom.properties"}]
            item["components"] = nested
        yield item


def web_components(server):
    prefix = "BOOT-INF/classes/static/"
    assets = {k[len(prefix):]: server.read(k) for k in server.namelist()
              if k.startswith(prefix) and not k.endswith("/")}
    dist = WEB / "dist"
    local = {p.relative_to(dist).as_posix(): p.read_bytes() for p in dist.rglob("*") if p.is_file()}
    require(assets and assets == local, "web/dist and the packaged UI differ")
    packages = json.loads((WEB / "package-lock.json").read_bytes())["packages"]
    manifest = json.loads((WEB / "package.json").read_bytes())
    require(packages[""]["dependencies"] == manifest["dependencies"], "Outdated npm lockfile")
    for path, entry in packages.items():
        if not path or entry.get("dev"):
            continue
        name = path.split("node_modules/")[-1]
        require(path == "node_modules/" + name and ".." not in name.split("/"), f"Unexpected npm layout: {path}")
        installed = json.loads((WEB / path / "package.json").read_bytes())
        require((name, entry["version"]) == (installed["name"], installed["version"]), f"npm mismatch: {path}")
        group, _, artifact = name.rpartition("/")
        item = component("npm", group, artifact, entry["version"])
        algorithm, value = entry["integrity"].split("-", 1)
        digest = base64.b64decode(value, validate=True)
        require(algorithm == "sha512" and len(digest) == 64, f"Invalid tarball integrity: {name}")
        item["hashes"] = [{"alg": "SHA-512", "content": digest.hex()}]
        item["properties"] = [{"name": "jarbor:npm:source", "value": "web/package-lock.json#" + path}]
        yield item


def generate(repository):
    binary = JAR.read_bytes()
    with ZipFile(io.BytesIO(binary)) as server:
        root, = coordinates(server)
        app = component("maven", *root, kind="application")
        app["hashes"] = [{"alg": "SHA-256", "content": sha256(binary)}]
        libs = list(maven_components(server, repository))
        web = list(web_components(server))
    components = sorted(libs + web, key=lambda item: item["purl"])
    nested = [part for item in libs for part in item.get("components", [])]
    refs = [item["bom-ref"] for item in [app, *components, *nested]]
    require(len(refs) == len(set(refs)), "Ambiguous component identities")
    print(f"{len(libs)} nested JARs, {len(nested)} additional Maven descriptors, {len(web)} npm runtime packages")
    return {"bomFormat": "CycloneDX", "specVersion": "1.6", "version": 1,
            "metadata": {"component": app}, "components": components}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repository", type=Path, default=Path.home() / ".m2/repository")
    parser.add_argument("--output", type=Path, default=OUTPUT)
    parser.add_argument("--check", action="store_true", help="Compare against the existing file without writing")
    args = parser.parse_args()
    data = (json.dumps(generate(args.repository), indent=2, ensure_ascii=False) + "\n").encode()
    if args.check:
        require(args.output.read_bytes() == data, "SBOM does not match the current build")
    else:
        args.output.write_bytes(data)
    print("CycloneDX 1.6", sha256(data))


if __name__ == "__main__":
    main()
