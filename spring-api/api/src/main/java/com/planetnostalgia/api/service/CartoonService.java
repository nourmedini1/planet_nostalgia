package com.planetnostalgia.api.service;

import com.planetnostalgia.api.entity.Cartoon;
import org.springframework.stereotype.Service;

import java.util.List;

@Service
public class CartoonService {

    public List<Cartoon> listerTous() {
        return List.of(
                new Cartoon(1L, "Les Cités d'or", 1982, "Studio Pierrot / DIC"),
                new Cartoon(2L, "Code Lyoko", 2003, "MoonScoop")
        );
    }
}