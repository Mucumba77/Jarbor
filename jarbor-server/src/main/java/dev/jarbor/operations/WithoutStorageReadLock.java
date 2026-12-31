package dev.jarbor.operations;

import java.lang.annotation.*;

/** Use only for HTTP handlers independent of the object store or acquiring their own exclusive lock. */
@Target({ElementType.METHOD,ElementType.TYPE})
@Retention(RetentionPolicy.RUNTIME)
@Inherited
@interface WithoutStorageReadLock {}
