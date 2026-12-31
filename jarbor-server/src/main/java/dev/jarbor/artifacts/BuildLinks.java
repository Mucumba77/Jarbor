package dev.jarbor.artifacts;

import dev.jarbor.identity.Access;
import dev.jarbor.repositories.Catalog;
import java.util.List;
import java.util.UUID;

/** Visible builds referencing this exact repository instance and content. */
public interface BuildLinks {
    record Link(UUID id,String name,String number,String role){}
    List<Link> links(Access.User user,Catalog.Repo source,Storage.Item item);
}
