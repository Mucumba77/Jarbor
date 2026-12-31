package dev.jarbor.configuration.internal.persistence;

import org.springframework.data.jpa.repository.NativeQuery;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.Repository;

public interface SetupStore extends Repository<SetupEntity,String> {
    @Query("select count(s)>0 from SetupEntity s where s.step=:step")
    boolean existsByStep(String step);

    // Wait for a possibly still committing writer before taking a fresh receipt snapshot.
    @NativeQuery("select step from depot_setup where step='repositories' for update")
    String lockStep();

    default void lockSettings(){
        if(lockStep()==null)throw new IllegalStateException("Einrichtung der Repositories unvollständig.");
    }
}
