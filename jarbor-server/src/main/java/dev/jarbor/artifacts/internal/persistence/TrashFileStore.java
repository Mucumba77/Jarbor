package dev.jarbor.artifacts.internal.persistence;

import java.util.*;
import org.springframework.data.repository.Repository;

interface TrashFileStore extends Repository<TrashFileEntity,TrashFileEntity.Key> {
    List<TrashFileEntity> findByBatchOrderByPath(UUID batch);
}
