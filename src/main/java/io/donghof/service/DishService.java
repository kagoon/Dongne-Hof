package io.donghof.service;

import io.donghof.ai.DishGenerator;
import io.donghof.ai.DishRepository;
import io.donghof.core.DishCache;
import io.donghof.core.ErrorCode;
import io.donghof.core.TextSanitizer;
import io.donghof.core.VenueException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.stereotype.Service;

import java.util.Map;
import java.util.Optional;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.TimeUnit;

/**
 * AI 요리 생성 + 캐싱.
 * <ol>
 *   <li>메뉴명 정규화 → 캐시 키</li>
 *   <li>캐시 적중이면 즉시 반환</li>
 *   <li>미스면 single-flight: 같은 키를 동시에 주문해도 생성 호출은 딱 1번(비용 절감)</li>
 * </ol>
 */
@Service
public class DishService {
    private static final Logger log = LoggerFactory.getLogger(DishService.class);

    private final DishRepository repository;
    private final DishGenerator generator;
    private final ExecutorService aiExecutor;
    private final Map<String, CompletableFuture<DishCache>> inFlight = new ConcurrentHashMap<>();

    public DishService(DishRepository repository, DishGenerator generator,
                       @Qualifier("aiExecutor") ExecutorService aiExecutor) {
        this.repository = repository;
        this.generator = generator;
        this.aiExecutor = aiExecutor;
    }

    public static String cleanDishName(String raw) {
        String name = TextSanitizer.clean(raw, 20);
        if (name.isEmpty() || DishCache.normalizeKey(name).isEmpty()) {
            throw new VenueException(ErrorCode.INVALID_DISH);
        }
        return name;
    }

    public CompletableFuture<DishCache> getOrCreate(String displayName) {
        String key = DishCache.normalizeKey(displayName);
        Optional<DishCache> cached = repository.findByKey(key);
        if (cached.isPresent()) {
            return CompletableFuture.completedFuture(cached.get());
        }
        return inFlight.computeIfAbsent(key, k ->
                CompletableFuture.supplyAsync(() -> create(k, displayName), aiExecutor)
                        .orTimeout(30, TimeUnit.SECONDS)
                        .whenComplete((d, err) -> {
                            inFlight.remove(k);
                            if (err != null) {
                                log.warn("dish generation failed key={}", k, err);
                            }
                        }));
    }

    private DishCache create(String key, String displayName) {
        DishGenerator.Result r = generator.generate(key, displayName);
        DishCache dish = new DishCache(key, displayName, r.imageUrl(), r.description(),
                r.generatorName(), System.currentTimeMillis());
        return repository.save(dish);
    }

    public static Map<String, Object> view(DishCache d) {
        return Map.of("name", d.displayName(), "imageUrl", d.imageUrl(), "description", d.description());
    }
}
