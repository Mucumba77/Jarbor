"""Cross-check local candidate archives, the actual build, web version and SBOM."""
import argparse
import hashlib
import json
from pathlib import Path
import tarfile
import xml.etree.ElementTree as ET
import zipfile

ROOT = Path(__file__).resolve().parents[1]


def require(condition, message):
    if not condition:
        raise ValueError(message)


def digest(stream):
    with stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def verify(folder, sbom):
    version = ET.parse(ROOT / "pom.xml").findtext("{*}version")
    require(version, "No project version")
    for filename in ["package.json", "package-lock.json"]:
        data = json.loads((ROOT / "web" / filename).read_bytes())
        require(data["version"] == version, filename)
        if "packages" in data:
            require(data["packages"][""]["version"] == version, filename)
    jar = ROOT / "target/depot.jar"
    with zipfile.ZipFile(jar) as bundle:
        main = bundle.read("META-INF/MANIFEST.MF").decode().replace("\r\n", "\n").split("\n\n", 1)[0]
        fields = main.replace("\n ", "").splitlines()
        for key, value in [("Implementation-Version", version), ("Start-Class", "dev.jarbor.Jarbor"),
                           ("Main-Class", "org.springframework.boot.loader.launch.JarLauncher")]:
            matches = [line for line in fields if line.lower().startswith(key.lower() + ":")]
            require(matches == [f"{key}: {value}"], f"Wrong JAR attribute: {key}")
    license_hash = digest((ROOT / "LICENSE").open("rb"))
    require(license_hash == "cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30",
            "Unexpected Apache-2.0 license text")
    expected = digest(jar.open("rb"))
    component = json.loads(sbom.read_bytes())["metadata"]["component"]
    require(component["version"] == version, "SBOM version mismatch")
    require({"alg": "SHA-256", "content": expected} in component["hashes"], "SBOM hash mismatch")
    sums = (folder / "SHA256SUMS.txt").read_text("ascii").splitlines()
    require(len(sums) == 2, "Expected exactly two archive hashes")
    for system, extension, prefix in [("windows", "zip", "Jarbor"), ("linux", "tar.gz", "jarbor")]:
        name = f"Jarbor-{version}-{system}-x64.{extension}"
        path = folder / name
        require(f"{digest(path.open('rb'))}  {name}" in sums, f"{name}: wrong archive hash")
        with zipfile.ZipFile(path) if system == "windows" else tarfile.open(path) as archive:
            if system == "windows":
                require(archive.testzip() is None, "Invalid ZIP entry")
                names, reader = archive.namelist(), archive.open
            else:
                names, reader = archive.getnames(), archive.extractfile
            require(len(names) == len(set(names)), f"{name}: duplicate entries")
            require(digest(reader(f"{prefix}/LICENSE")) == license_hash, f"{name}: wrong license")
            require(digest(reader(f"{prefix}/depot.jar")) == expected, f"{name}: different JAR")
            print(f"{name}: {len(names)} entries, JAR SHA-256 {expected}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    parser.add_argument("sbom", type=Path)
    args = parser.parse_args()
    verify(args.folder, args.sbom)
