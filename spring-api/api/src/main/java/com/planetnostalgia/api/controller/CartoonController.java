package com.planetnostalgia.api.controller;

import com.planetnostalgia.api.entity.Cartoon;
import com.planetnostalgia.api.service.CartoonService;
import org.springframework.web.bind.annotation.CrossOrigin;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequestMapping("/api/cartoons")
@CrossOrigin(origins = "*")
public class CartoonController {

    private final CartoonService service;

    public CartoonController(CartoonService service) {
        this.service = service;
    }

    @GetMapping
    public List<Cartoon> getAll() {
        return service.listerTous();
    }
}