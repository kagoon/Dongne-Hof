package io.donghof.ai;

import io.donghof.core.DishCache;
import org.springframework.stereotype.Repository;

import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;

@Repository
public class InMemoryDishRepository implements DishRepository {
    private static final int MAX_ENTRIES = 5_000;

    private final Map<String, DishCache> store = new ConcurrentHashMap<>();

    @Override
    public Optional<DishCache> findByKey(String key) {
        return Optional.ofNullable(store.get(key));
    }

    @Override
    public DishCache save(DishCache dish) {
        if (store.size() >= MAX_ENTRIES && !store.containsKey(dish.key())) {
            return dish; // 상한 초과 시 저장 생략(1단계 메모리 보호). 영속 저장소에선 제거.
        }
        DishCache prev = store.putIfAbsent(dish.key(), dish);
        return prev != null ? prev : dish;
    }

    @Override
    public long count() {
        return store.size();
    }
}
