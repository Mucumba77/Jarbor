package dev.jarbor.operations.internal.persistence;

import java.time.Instant;
import java.util.*;
import org.springframework.data.jpa.repository.*;
import org.springframework.data.repository.Repository;
import org.springframework.transaction.annotation.*;

public interface BackupFileStore extends Repository<BackupFileEntity,UUID> {
    record Archive(UUID id,Instant created,boolean scheduled,long bytes,long objects,long files,String sha256,
                   Instant verified,Boolean valid){}

    @Query("select f.id from BackupFileEntity f")
    List<UUID> known();

    List<Archive> findAllByOrderByCreatedDescIdAsc();
    Optional<Archive> findArchiveById(UUID id);
    Optional<Archive> findByIdAndValidTrueAndVerifiedIsNotNull(UUID id);

    // Re-discovery of a sidecar can never replace an existing digest or verification.
    @Transactional
    @Modifying @Query("""
            insert into BackupFileEntity (id,created,scheduled,bytes,objects,files,sha256)
            values (:id,:created,:scheduled,:bytes,:objects,:files,:sha256)
            on conflict (id) do nothing
            """)
    int register(UUID id,Instant created,boolean scheduled,long bytes,long objects,long files,String sha256);

    @Transactional
    @Modifying @Query("update BackupFileEntity f set f.verified=instant,f.valid=:valid where f.id=:id")
    int verify(UUID id,boolean valid);
}
