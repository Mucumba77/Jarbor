package dev.jarbor.artifacts;

import dev.jarbor.repositories.RepositoryInventory.Totals;
import java.time.Instant;
import java.util.*;
import java.util.function.*;

/** Inventory reads over live files and trash, retaining every path for the repair fingerprint. */
public interface ArtifactInspection {
    record ObjectRow(String sha256,String repo,String path,boolean trash,long refs,long minSize,long maxSize,long total){}
    record Binding(String repo,String path,boolean trash,long size,String batch,Instant created){}

    void inspect(BooleanSupplier cancelled,Consumer<Runnable> cancellation,Consumer<ObjectRow> inspect);
    void bindings(String sha256,Consumer<Binding> consume);
    Map<String,Totals> active(List<String> keys);
    Map<String,Totals> deleted();
}
