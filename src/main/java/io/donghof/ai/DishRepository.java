package io.donghof.ai;

import io.donghof.core.DishCache;

import java.util.Optional;

/** 요리 캐시 저장소. 2단계에서 JPA(DishCacheEntity) 구현으로 교체. */
public interface DishRepository {
    Optional<DishCache> findByKey(String key);

    DishCache save(DishCache dish);

    long count();
}
