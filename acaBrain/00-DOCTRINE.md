---
title: "Doctrine de rangement du Brain"
type: doctrine
identity: common
---

# Doctrine de rangement du Brain

Référence pour tout classement, import ou tri dans `acaBrain/`. Toute session Claude Code, et toute personne qui range une note à la main, la suit. Elle vaut pour tous les espaces déclarés dans `config/spaces.yaml`, quels qu'ils soient.

## Règle 1 : un dossier par espace

Chaque espace a son dossier `acaBrain/<slug>/` (le slug de `config/spaces.yaml`). Les espaces ne se mélangent pas : une note appartient à un seul espace. Ce qui vaut pour tous va à la racine, lié depuis `_MOC-Home`.

## Ce que contient un espace

| Dossier | Contient |
|---|---|
| `_MOC-<Nom>.md` | La carte de l'espace : elle relie ses objectifs et ses dossiers. Écrite à l'onboarding. |
| `objectifs/` | Une note par objectif : pourquoi, but final, sous-objectifs. Écrite à l'onboarding, nourrie ensuite. |
| `knowledge/` | Le wiki des notions du métier de l'espace. **1 page = 1 notion = 1 skill** : quelques lignes sur ce qu'est la notion, des liens `[[...]]` vers les notions voisines, et la skill qui l'applique (ou « aucune skill »). Le nom du fichier est le nom de la notion. Indexé par `_MOC-Knowledge.md`. |
| d'autres dossiers, au besoin | Créés quand le contenu arrive, jamais d'avance : `profil/`, `projets/`, `administration/`, `catalogue/`... Le nom dit ce qu'on y trouve. |
| `_inbox_root/` (racine) | Sas de tri temporaire. Rien n'y reste. |

**Le Brain catalogue les médias lourds, il ne les stocke pas.** Sons, sets, masters et vidéos restent sur la machine ; une note de `catalogue/` les décrit avec leur chemin.

## Règle 2 : le destinataire prime sur le format

C'est **pour qui** un document a été produit qui décide de son dossier, jamais son format. Un texte écrit pour un client va avec ce client, pas dans « articles ». Un modèle n'est une méthode que s'il ne porte ni la marque, ni les données, ni la voix de quelqu'un d'autre. En cas de doute, ouvrir le fichier et chercher un marqueur (nom de marque, URL, signature).

## Règle 3 : chaque dossier a sa carte

Chaque dossier porte un `_MOC-<Catégorie>.md` qui indexe son contenu. La carte d'espace relie les cartes de catégorie, `_MOC-Home.md` relie les espaces. Les sous-dossiers (un client, un projet) n'ont pas de carte propre : la carte de leur catégorie les indexe.

- **Aucune note orpheline.** Toute note est joignable depuis une carte, y compris les `.csv` et `.pdf`, liés avec leur extension (`[[fichier.pdf]]`). Un import n'est fini que quand la carte est à jour.
- **Pas de crochets dans les noms de fichier.** Obsidian ne sait pas viser un nom qui contient `[` ou `]` : le lien casse. Remplacer par des parenthèses ou des tirets.
- **Pas de dossier « archives ».** Ce qui n'a plus de valeur de référence sort du Brain vers `.backups/` (déplacé, jamais supprimé sans accord). Un dossier d'archives devient vite une deuxième boîte d'entrée.

**Contrôle de couverture**, après tout import ou réorganisation : `python scripts/healthcheck.py` signale les notes qu'aucune carte ne relie. À la main, depuis `acaBrain/` :

```bash
# fichiers (clé = nom sans .md), puis cibles citées par les cartes
find . -type f ! -path './.obsidian/*' ! -name '_MOC-*' ! -name '00-DOCTRINE.md' -printf '%f\n' | sed -E 's/\.md$//' | sort -u > /tmp/f.txt
grep -ho '\[\[[^]]*\]\]' $(find . -name '_MOC-*.md') | sed 's/^\[\[//; s/\]\]$//' | sort -u > /tmp/l.txt
comm -23 /tmp/f.txt /tmp/l.txt   # fichiers hors de toute carte : doit être vide
```

## Doublons (même titre, dates différentes)

Quand un import ramène plusieurs fichiers du même titre, on garde la version la plus récente (le `modified` du frontmatter). Si les contenus diffèrent vraiment (comparés, pas seulement datés), on garde les deux sous des noms explicites. Les autres versions vont dans `.backups/`.

## Frontmatter

```yaml
---
title: "..."
type: note | moc | objectif
identity: <slug de l'espace> | common
source: ...        # facultatif : d'où vient la note (import, entretien, chat)
modified: AAAA-MM-JJ
---
```

## Boîte d'entrée

Tout nouvel import arrive d'abord dans `_inbox_root/`. Un tri le range ensuite à sa place. Cible : jamais plus de 20 à 30 fichiers en attente. Un fichier dont la place est évidente ne reste pas plus d'une session.

## Historique

- 2026-11-29 : doctrine réécrite pour tous les espaces. L'ancienne, propre aux espaces d'exemple du modèle, est rangée dans `.backups/`.
