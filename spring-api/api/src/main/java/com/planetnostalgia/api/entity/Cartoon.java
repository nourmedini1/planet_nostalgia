package com.planetnostalgia.api.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;


@Entity // <-- 1. Right above the class name
@Table(name = "cartoons")
public class Cartoon {

    @Id // <-- 2. Right above the primary key field
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false)
    private String titre;
    private Integer anneeDebut;
    private String studio;

    public Cartoon() {}

    public Cartoon(Long id, String titre, Integer anneeDebut, String studio) {
        this.id = id;
        this.titre = titre;
        this.anneeDebut = anneeDebut;
        this.studio = studio;
    }

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }

    public String getTitre() { return titre; }
    public void setTitre(String titre) { this.titre = titre; }

    public Integer getAnneeDebut() { return anneeDebut; }
    public void setAnneeDebut(Integer anneeDebut) { this.anneeDebut = anneeDebut; }

    public String getStudio() { return studio; }
    public void setStudio(String studio) { this.studio = studio; }
}