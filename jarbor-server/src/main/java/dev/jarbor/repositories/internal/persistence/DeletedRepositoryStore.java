package dev.jarbor.repositories.internal.persistence;

import org.springframework.data.jpa.repository.JpaRepository;

interface DeletedRepositoryStore extends JpaRepository<DeletedRepository,String> {}
