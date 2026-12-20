package io.donghof;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.context.properties.ConfigurationPropertiesScan;

@SpringBootApplication
@ConfigurationPropertiesScan
public class DonghofApplication {
    public static void main(String[] args) {
        SpringApplication.run(DonghofApplication.class, args);
    }
}
