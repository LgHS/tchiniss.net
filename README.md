# Tchiniss.net

Site statique du projet **Tchiniss.net**, [Liège Hackerspace](https://lghs.be) : déploiement et exploration d'un réseau mesh (chat local + IoT) sur la région du Grand Liège.

## Stack

HTML/CSS/JS statique, sans build step.

## Structure

```
index.html          Page d'accueil
carte.html           Carte des relais
nommage.html         Générateur de nom de module
css/style.css        Styles communs
css/carte.css         Styles de la carte
css/nommage.css       Styles du générateur de nom
js/carte.js          Logique de la carte (Leaflet)
js/nommage.js        Logique du générateur de nom
data/relais.json              Données des relais (voir ci-dessous)
data/locode_be.json           Liste des communes belges (code LOCODE + nom)
data/pays.json                Liste des pays (code ISO2 + nom) pour le nom de compagnon
assets/                       Images, favicon, etc.
scripts/liens.py              Génère data/liens.json depuis l'analyzer ON8AR (voir ci-dessous)
.github/workflows/deploy.yml  Déploiement automatique FTP (voir ci-dessous)
```

## Carte des relais

La carte (`carte.html`) affiche les relais déclarés dans `data/relais.json`, un tableau d'objets avec ce schéma :

```json
{
  "id": "identifiant-unique",
  "nom": "Nom affiché",
  "type": "Répéteur | Compagnon",
  "statut": "projet | déploiement | actif | test | maintenance | hors-service",
  "proprietaire": "Liège Hackerspace",
  "frequence_mhz": 868,
  "date_deploiement": "2026-10-07",
  "position": {
    "lat": 50.6326,
    "lon": 5.5797,
    "rayon_m": 700
  },
  "altitude_m": 90,
  "antenne": {
    "type": "Yagi directive",
    "gain_dbi": 10,
    "polarisation": "verticale"
  },
  "hardware": {
    "modele": "Heltec V4",
    "firmware": "MeshCore",
    "alimentation": "solaire",
    "batterie_mah": 11600
  },
  "description": "Texte libre affiché dans la popup."
}
```

**Champs obligatoires** (sans ça, le relais n'apparaît pas sur la carte) : `position.lat`, `position.lon`.

**Fortement recommandés** (techniquement optionnels, mais le relais devient inexploitable sans) : `id` (clé interne unique, jamais affichée), `nom` (titre de la popup).

**Optionnels** (affichés dans la popup seulement si présents) : `type`, `statut`, `proprietaire`, `frequence_mhz`, `date_deploiement` (format `AAAA-MM-JJ`), `bridge_avec` (voir ci-dessous), `cle_publique` (clé publique MeshCore du module, sert à récupérer ses liaisons radio), `position.rayon_m` (défaut 700 m si absent), `altitude_m`, `hauteur_installation_m` (affiché en complément de `altitude_m`, ex: « Altitude : 112 m (+11 m hauteur installation) »), `antenne.*`, `hardware.*`, `description`.

**Bridge** (`bridge_avec`) : identifiant (`id`) d'un autre relais avec lequel celui-ci forme un pont fonctionnel (ex: un même appareil relayant entre 868 et 433 MHz). À renseigner sur les deux entrées, chacune pointant vers l'`id` de l'autre. **Attention** : le fait que deux relais partagent la même position ne signifie pas qu'ils sont bridgés, ce sont deux informations indépendantes. Affichage :
- Positions différentes : une ligne mauve en pointillés relie les deux cercles sur la carte, avec « 🌉 NomA ↔ NomB » en infobulle au survol.
- Même site (déjà regroupés dans un seul cercle) : la popup affiche le détail complet des deux relais **côte à côte, en deux colonnes**, séparées par une flèche ↔.

**Important** : `position.lat`/`position.lon` doivent être volontairement approximatifs (pas l'adresse exacte de l'antenne). La carte affiche un cercle de rayon `rayon_m` (700 m par défaut) plutôt qu'un point précis, justement pour ne pas révéler d'emplacement exact. En dessous d'un certain niveau de zoom, le cercle agrandit temporairement son rayon affiché pour rester visible à l'écran (sans changer `rayon_m` dans les données), voir `ajusterRayonsVisibles` dans `js/carte.js`.

**Gabarit pour ajouter un relais** : copier ce bloc dans le tableau de `data/relais.json` (après la dernière entrée, précédée d'une virgule) et ajuster/retirer les champs selon le relais réel.

```json
{
  "id": "identifiant-unique-slug",
  "nom": "BE-XXX-NomDuRelais-tchs.be",
  "type": "Répéteur",
  "statut": "actif",
  "proprietaire": "Nom du propriétaire",
  "frequence_mhz": 868,
  "date_deploiement": "2026-01-01",
  "position": {
    "lat": 50.0000000,
    "lon": 5.0000000,
    "rayon_m": 700
  },
  "altitude_m": 90,
  "antenne": {
    "type": "Yagi directive",
    "gain_dbi": 10,
    "polarisation": "verticale"
  },
  "hardware": {
    "modele": "RAK4631",
    "firmware": "MeshCore",
    "alimentation": "solaire",
    "batterie_mah": 11600
  },
  "description": "Texte libre affiché dans la popup (optionnel)."
}
```

**Sites multi-relais** : si plusieurs relais partagent la même position (même site, par ex. deux fréquences sur le même pylône), la carte les regroupe automatiquement en un seul cercle, avec le détail de chaque relais dans la popup, plutôt que d'afficher des cercles superposés illisibles.

**Couleur des cercles** (voir `js/carte.js`, fonctions `couleurRelais` et `groupeEstPonte`) :

1. Site dont au moins un relais a un `bridge_avec` valide → **mauve** (`#a855f7`), peu importe le statut. La simple présence de plusieurs relais sur un site, sans `bridge_avec`, ne déclenche pas cette couleur.
2. Sinon, si le statut du relais principal du site est `test`, `déploiement`, `maintenance`, `projet` ou `hors-service` → couleur dédiée à ce statut (`test` ambre, `déploiement` orange, `maintenance` rouge, `projet` cyan, `hors-service` gris).
3. Sinon (statut `actif`, ou non renseigné) → couleur de la fréquence (`868` MHz vert, `433` MHz bleu, autre fréquence gris neutre par défaut).

## Liaisons radio entre nos modules

`scripts/liens.py` interroge l'API publique de l'analyzer ON8AR (https://analyzer.on8ar.eu) pour chaque module de `data/relais.json` qui a une `cle_publique`, et garde uniquement les liaisons entre nos propres modules, observées sur les 7 derniers jours. Le résultat est écrit dans `data/liens.json`, qui est versionné : les liaisons ne changent que quand on relance le script à la main (`python3 scripts/liens.py`) puis qu'on committe le fichier.

Sur la carte : trait rose plein pour une liaison entendue dans les deux sens, pointillé pour un seul sens, épaisseur selon le nombre de paquets. Au survol, le détail du nombre de paquets dans chaque sens. Un trait disparaît quand un de ses deux modules est masqué par les filtres.

Le script récupère aussi les voisins directs (0 hop) hors réseau Tchiniss : répéteurs et salons uniquement, pas les compagnons, avec des positions arrondies à 3 décimales. Ils apparaissent en petits points gris foncé, reliés par des traits fins de la même couleur, masqués par défaut et affichables via la pastille « Autres voisins ». Un voisin est dit **structurant** (en jaune orangé, avec sa propre pastille pour l'afficher ou le masquer) quand il échange dans les deux sens avec des nodes Tchiniss qui ne s'entendent pas directement entre eux : c'est lui qui relie des parties de notre réseau qui seraient sinon isolées (ex : Lixhe, relié au reste via NL-LI-Eijsden RP409).

L'API n'autorise pas les appels depuis le navigateur, d'où ce fichier généré à l'avance.

## Générateur de nom de module

La page `nommage.html` propose deux formulaires au choix (case à cocher en haut de page), tous deux limités aux **31 octets** acceptés par MeshCore pour un nom annoncé (23 si la localisation est incluse dans l'annonce). Le formulaire calcule en direct le nombre d'octets restants et **bloque la saisie** une fois le budget atteint. Un bouton « Copier » copie le nom généré dans le presse-papiers.

**Nom de répéteur** : format `BE-{commune}-{libre}.tchs.be`, où `{commune}` est un code LOCODE à 3 lettres choisi dans `data/locode_be.json` (recherche par nom de commune). Un sélecteur « Bridge » insère `-B4` (bridge 433) ou `-B8` (bridge 868) juste avant le suffixe, ex: `BE-LGG-LGHS-B4.tchs.be`.

**Nom de compagnon** : format `{drapeau}{pseudo}.tchs.be` (pas de séparateur entre le drapeau et le pseudo, pour économiser un octet sur un budget déjà serré), où `{drapeau}` est l'emoji du pays choisi dans `data/pays.json` (Belgique par défaut), généré depuis son code ISO2 (pas d'image, uniquement les symboles indicateurs régionaux Unicode). Le drapeau coûte 8 octets, ce qui réduit d'autant le budget disponible pour le pseudo.

## Déploiement

`.github/workflows/deploy.yml` déploie automatiquement le site par FTPS vers l'hébergement o2switch à chaque push sur `main` (ou manuellement via l'onglet Actions de GitHub, "Run workflow"). Aucun build n'est nécessaire, le workflow fait juste un checkout puis copie les fichiers (sauf `scripts/`, `.github/` et le README).

À configurer une seule fois dans les secrets du dépôt GitHub (Settings → Secrets and variables → Actions) : `FTP_SERVER`, `FTP_USER`, `FTP_PASS`.

## Développement local

Ouvrir `index.html` dans un navigateur, ou servir le dossier avec un serveur statique quelconque, par ex. :

```sh
python3 -m http.server
```

## Liens

- Wiki du projet : https://wiki.liegehacker.space/shelves/tchinissnet
- Contact : ping@lghs.be
