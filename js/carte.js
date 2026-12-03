// Couleurs qui remplacent la couleur par fréquence quand le statut sort du
// fonctionnement normal. "actif" (et tout statut non listé ici) utilise la
// couleur de la fréquence à la place, voir couleurFrequence().
const STATUT_COULEURS = {
  test: "#fbbf24",
  déploiement: "#f97316",
  maintenance: "#ef4444",
  projet: "#06b6d4",
  "hors-service": "#6b7280",
};

const FREQUENCE_COULEURS = {
  868: "#21c55d",
  433: "#3b82f6",
};
const COULEUR_FREQUENCE_DEFAUT = "#9ca3af";

const COULEUR_SITE_MULTIPLE = "#a855f7";
const COULEUR_LIEN = "#db2777";
const COULEUR_VOISIN = "#475569";
const COULEUR_STRUCTURANT = "#f59e0b";
const URL_ANALYZER_NODE = "https://analyzer.on8ar.eu/#/nodes/";
const RAYON_PAR_DEFAUT_M = 700;
const RAYON_MIN_PIXELS = 6;

function couleurStatut(statut) {
  return STATUT_COULEURS[statut] || COULEUR_FREQUENCE_DEFAUT;
}

function couleurFrequence(freq) {
  return FREQUENCE_COULEURS[freq] ?? COULEUR_FREQUENCE_DEFAUT;
}

function couleurRelais(relais) {
  if (relais.statut && relais.statut !== "actif" && STATUT_COULEURS[relais.statut]) {
    return STATUT_COULEURS[relais.statut];
  }
  return couleurFrequence(relais.frequence_mhz);
}

function echapper(valeur) {
  const div = document.createElement("div");
  div.textContent = valeur ?? "";
  return div.innerHTML;
}

function formaterDate(dateIso) {
  const [annee, mois, jour] = dateIso.split("-");
  if (!annee || !mois || !jour) return dateIso;
  return `${jour}/${mois}/${annee}`;
}

function ligneBridge(relaisA, relaisB) {
  return `<div class="popup-bridge">🌉 <strong>${echapper(relaisA.nom)}</strong> &harr; <strong>${echapper(relaisB.nom)}</strong></div>`;
}

function contenuRelais(relais, relaisParId, masquerLigneBridge) {
  const antenne = relais.antenne || {};
  const hardware = relais.hardware || {};
  const pont = !masquerLigneBridge && relais.bridge_avec ? relaisParId.get(relais.bridge_avec) : null;
  const lignes = [
    `<strong>${echapper(relais.nom)}</strong>`,
    pont ? ligneBridge(relais, pont) : null,
    relais.type ? `Type : ${echapper(relais.type)}` : null,
    relais.statut ? `Statut : ${echapper(relais.statut)}` : null,
    relais.proprietaire ? `Propriétaire : ${echapper(relais.proprietaire)}` : null,
    relais.frequence_mhz != null ? `Fréquence : ${echapper(relais.frequence_mhz)} MHz` : null,
    relais.date_deploiement ? `Déployé le : ${echapper(formaterDate(relais.date_deploiement))}` : null,
    relais.altitude_m != null
      ? `Altitude : ${echapper(relais.altitude_m)} m${relais.hauteur_installation_m != null ? ` (+${echapper(relais.hauteur_installation_m)} m hauteur installation)` : ""}`
      : null,
    antenne.type
      ? `Antenne : ${echapper(antenne.type)}${antenne.gain_dbi ? ` (${echapper(antenne.gain_dbi)} dBi)` : ""}`
      : null,
    hardware.modele ? `Matériel : ${echapper(hardware.modele)}` : null,
    hardware.firmware ? `Firmware : ${echapper(hardware.firmware)}` : null,
    hardware.alimentation ? `Alimentation : ${echapper(hardware.alimentation)}` : null,
    hardware.batterie_mah != null ? `Batterie : ${echapper(hardware.batterie_mah)} mAh` : null,
  ].filter(Boolean);

  let html = lignes.join("<br>");
  if (relais.description) {
    html += `<br><br>${echapper(relais.description)}`;
  }
  const lien = lienAnalyzer(relais.cle_publique);
  if (lien) html += `<br>${lien}`;
  return html;
}

function trouverPaireBridgeeDansGroupe(membres, relaisParId) {
  for (const relais of membres) {
    if (!relais.bridge_avec) continue;
    const partenaire = relaisParId.get(relais.bridge_avec);
    if (partenaire && membres.includes(partenaire)) {
      return [relais, partenaire];
    }
  }
  return null;
}

function contenuBridgeDetaille(relaisA, relaisB, relaisParId) {
  return `
    <div class="popup-bridge-entete">🌉 Bridge</div>
    <div class="popup-bridge-cote-a-cote">
      <div class="popup-bridge-colonne">${contenuRelais(relaisA, relaisParId, true)}</div>
      <div class="popup-bridge-fleche">&harr;</div>
      <div class="popup-bridge-colonne">${contenuRelais(relaisB, relaisParId, true)}</div>
    </div>
  `;
}

function contenuPopupSite(membres, relaisParId) {
  if (membres.length === 1) {
    return contenuRelais(membres[0], relaisParId, false);
  }

  const paireBridgee = trouverPaireBridgeeDansGroupe(membres, relaisParId);
  const idsPaireBridgee = new Set(paireBridgee ? paireBridgee.map((r) => r.id) : []);
  const autres = membres.filter((r) => !idsPaireBridgee.has(r.id));

  const blocs = [];
  if (!paireBridgee || autres.length > 0) {
    blocs.push(`<strong>${membres.length} relais sur ce site</strong>`);
  }
  if (paireBridgee) {
    blocs.push(contenuBridgeDetaille(paireBridgee[0], paireBridgee[1], relaisParId));
  }
  blocs.push(...autres.map((r) => contenuRelais(r, relaisParId, false)));

  return blocs.join("<hr>");
}

function afficherErreur(message) {
  const conteneur = document.getElementById("map");
  conteneur.innerHTML = `<p class="map-error">${echapper(message)}</p>`;
}

const ORDRE_STATUTS = ["projet", "déploiement", "actif", "test", "maintenance", "hors-service"];

let carteLeaflet = null;
let entrees = []; // { membres: [relais...], cercle, couche, rayonBase }
let traitsLiens = []; // { a: id, b: id, trait }
let traitsExternes = []; // { a: id, cle: clé du voisin, trait }
let pointsVoisins = new Map(); // clé du voisin -> point
let structurants = new Set(); // clés des voisins qui relient nos îlots

const LIBELLES_STATUTS = {
  projet: "Projet",
  déploiement: "Déploiement",
  actif: "Actif",
  test: "Test",
  maintenance: "Maintenance",
  "hors-service": "Hors service",
};

function creerCaseFiltre(groupe, valeur, libelle, classePastille, couleur) {
  const label = document.createElement("label");
  label.className = "chip";

  const input = document.createElement("input");
  input.type = "checkbox";
  input.checked = true;
  input.dataset.groupe = groupe;
  input.dataset.valeur = valeur;
  input.addEventListener("change", appliquerFiltres);
  label.appendChild(input);

  const pastille = document.createElement("span");
  pastille.className = classePastille ? `dot ${classePastille}` : "dot";
  if (couleur) pastille.style.background = couleur;
  label.appendChild(pastille);

  label.append(libelle);
  return label;
}

function construireFiltres(listeRelais) {
  const statutsPresents = new Set(listeRelais.map((r) => r.statut).filter(Boolean));
  const statuts = ORDRE_STATUTS.filter((s) => statutsPresents.has(s));

  const frequences = [
    ...new Set(listeRelais.map((r) => r.frequence_mhz).filter((f) => f != null)),
  ].sort((a, b) => a - b);

  const conteneurStatuts = document.getElementById("filtre-statuts");
  const conteneurFrequences = document.getElementById("filtre-frequences");

  statuts.forEach((statut) => {
    const libelle = LIBELLES_STATUTS[statut] || statut;
    const pastille = statut === "actif" ? ["dot-actif", null] : [null, couleurStatut(statut)];
    conteneurStatuts.appendChild(creerCaseFiltre("statut", statut, libelle, ...pastille));
  });

  frequences.forEach((freq) => {
    conteneurFrequences.appendChild(
      creerCaseFiltre("frequence", String(freq), `${freq} MHz`, null, couleurFrequence(freq))
    );
  });
}

function appliquerFiltres() {
  const statutsActifs = new Set(
    [...document.querySelectorAll('input[data-groupe="statut"]:checked')].map((i) => i.dataset.valeur)
  );
  const frequencesActives = new Set(
    [...document.querySelectorAll('input[data-groupe="frequence"]:checked')].map((i) => i.dataset.valeur)
  );

  const idsVisibles = new Set();

  entrees.forEach(({ membres, couche }) => {
    const visibles = membres.filter((relais) => {
      const statutOk = !relais.statut || statutsActifs.has(relais.statut);
      const frequenceOk = relais.frequence_mhz == null || frequencesActives.has(String(relais.frequence_mhz));
      return statutOk && frequenceOk;
    });
    visibles.forEach((relais) => idsVisibles.add(relais.id));
    basculerCouche(couche, visibles.length > 0);
  });

  const caseLiens = document.getElementById("afficher-liens");
  const afficherLiens = !caseLiens || caseLiens.checked;
  traitsLiens.forEach(({ a, b, trait }) => {
    basculerCouche(trait, afficherLiens && idsVisibles.has(a) && idsVisibles.has(b));
  });

  const caseVoisins = document.getElementById("afficher-voisins");
  const afficherVoisins = !caseVoisins || caseVoisins.checked;
  const caseStructurants = document.getElementById("afficher-structurants");
  const afficherStructurants = !caseStructurants || caseStructurants.checked;
  const voisinsVisibles = new Set();
  traitsExternes.forEach(({ a, cle, trait }) => {
    const typeAffiche = structurants.has(cle) ? afficherStructurants : afficherVoisins;
    const visible = typeAffiche && idsVisibles.has(a);
    if (visible) voisinsVisibles.add(cle);
    basculerCouche(trait, visible);
  });
  pointsVoisins.forEach((point, cle) => basculerCouche(point, voisinsVisibles.has(cle)));
}

function basculerCouche(couche, visible) {
  if (visible && !carteLeaflet.hasLayer(couche)) {
    couche.addTo(carteLeaflet);
    if (couche.options.derriere) couche.bringToBack();
  } else if (!visible && carteLeaflet.hasLayer(couche)) {
    carteLeaflet.removeLayer(couche);
  }
}

function cleSite(relais) {
  const { lat, lon } = relais.position || {};
  if (typeof lat !== "number" || typeof lon !== "number") return null;
  return `${lat.toFixed(4)},${lon.toFixed(4)}`;
}

function regrouperParSite(listeRelais) {
  const groupes = new Map();
  listeRelais.forEach((relais) => {
    const cle = cleSite(relais);
    if (cle === null) return;
    if (!groupes.has(cle)) groupes.set(cle, []);
    groupes.get(cle).push(relais);
  });
  return [...groupes.values()];
}

function construireIndexParId(listeRelais) {
  const index = new Map();
  listeRelais.forEach((relais) => {
    if (relais.id) index.set(relais.id, relais);
  });
  return index;
}

const STATUTS_PAR_GRAVITE = ["hors-service", "maintenance", "test", "déploiement", "projet"];

function statutPrioritaire(membres) {
  return STATUTS_PAR_GRAVITE.find((s) => membres.some((r) => r.statut === s)) || null;
}

function groupeEstPonte(membres, relaisParId) {
  return membres.some((r) => r.bridge_avec && relaisParId.has(r.bridge_avec));
}

function dessinerLiaisonsBridge(listeRelais, relaisParId) {
  const dejaTracees = new Set();

  listeRelais.forEach((relais) => {
    if (!relais.bridge_avec) return;
    const partenaire = relaisParId.get(relais.bridge_avec);
    if (!partenaire || !relais.position || !partenaire.position) return;

    const cle = [relais.id, partenaire.id].sort().join("|");
    if (dejaTracees.has(cle)) return;
    dejaTracees.add(cle);

    const memePosition = cleSite(relais) === cleSite(partenaire);
    if (memePosition) return; // déjà dans le même cercle, pas besoin de ligne

    L.polyline(
      [
        [relais.position.lat, relais.position.lon],
        [partenaire.position.lat, partenaire.position.lon],
      ],
      {
        color: COULEUR_SITE_MULTIPLE,
        weight: 2,
        opacity: 0.8,
        dashArray: "6 6",
      }
    )
      .addTo(carteLeaflet)
      .bindTooltip(ligneBridge(relais, partenaire), { sticky: true });
  });
}

function contenuLien(relaisA, relaisB, lien, fenetreJours) {
  return [
    `<strong>${echapper(relaisA.nom)}</strong> &harr; <strong>${echapper(relaisB.nom)}</strong>`,
    `${echapper(relaisA.nom)} entend ${echapper(relaisB.nom)} : ${lien.a_entend_b} paquets`,
    `${echapper(relaisB.nom)} entend ${echapper(relaisA.nom)} : ${lien.b_entend_a} paquets`,
    `Sur les ${fenetreJours} derniers jours`,
  ].join("<br>");
}

function dessinerLiens(donnees, relaisParId) {
  traitsLiens = [];

  donnees.liens.forEach((lien) => {
    const relaisA = relaisParId.get(lien.a);
    const relaisB = relaisParId.get(lien.b);
    if (!relaisA || !relaisB || cleSite(relaisA) === cleSite(relaisB)) return;

    const dansLesDeuxSens = lien.a_entend_b > 0 && lien.b_entend_a > 0;
    const total = lien.a_entend_b + lien.b_entend_a;

    const trait = L.polyline(
      [
        [relaisA.position.lat, relaisA.position.lon],
        [relaisB.position.lat, relaisB.position.lon],
      ],
      {
        color: COULEUR_LIEN,
        weight: 1 + Math.min(1, Math.log10(total + 1) / 3),
        opacity: 0.8,
        dashArray: dansLesDeuxSens ? null : "3 5",
        derriere: true,
      }
    )
      .addTo(carteLeaflet)
      .bindTooltip(contenuLien(relaisA, relaisB, lien, donnees.fenetre_jours), { sticky: true })
      .bringToBack();

    traitsLiens.push({ a: lien.a, b: lien.b, trait });
  });

  dessinerVoisinsExternes(donnees, relaisParId);

  const info = document.getElementById("liens-info");
  if (info && donnees.genere_le) {
    const date = new Date(donnees.genere_le);
    info.textContent = `Liens observés sur ${donnees.fenetre_jours} jours, mis à jour le ${date.toLocaleString("fr-BE")}`;
  }
  appliquerFiltres();
}

function lienAnalyzer(cle) {
  if (!/^[0-9a-f]{64}$/i.test(cle || "")) return "";
  return `<a href="${URL_ANALYZER_NODE}${cle}" target="_blank" rel="noopener">Voir sur l'analyzer ON8AR</a>`;
}

// Regroupe nos nodes en îlots reliés directement entre eux (liens internes).
function ilotsInternes(liens) {
  const parent = new Map();
  const racine = (x) => {
    if (!parent.has(x)) parent.set(x, x);
    while (parent.get(x) !== x) x = parent.get(x);
    return x;
  };
  liens.forEach((l) => parent.set(racine(l.a), racine(l.b)));
  return racine;
}

// Un voisin est structurant s'il échange dans les deux sens avec des nodes
// de nos îlots différents : il relie des parties de notre réseau qui seraient
// sinon isolées les unes des autres.
function voisinsStructurants(donnees) {
  const ilot = ilotsInternes(donnees.liens || []);
  const ilotsParVoisin = new Map();
  (donnees.liens_externes || []).forEach((l) => {
    if (l.a_entend_voisin === 0 || l.voisin_entend_a === 0) return;
    if (!ilotsParVoisin.has(l.voisin)) ilotsParVoisin.set(l.voisin, new Set());
    ilotsParVoisin.get(l.voisin).add(ilot(l.a));
  });
  return new Set([...ilotsParVoisin].filter(([, ilots]) => ilots.size >= 2).map(([cle]) => cle));
}

function dessinerVoisinsExternes(donnees, relaisParId) {
  traitsExternes = [];
  pointsVoisins = new Map();
  const voisinParCle = new Map((donnees.voisins || []).map((v) => [v.cle, v]));
  structurants = voisinsStructurants(donnees);

  voisinParCle.forEach((voisin, cle) => {
    const cleStructurant = structurants.has(cle);
    const point = L.circleMarker([voisin.lat, voisin.lon], {
      radius: cleStructurant ? 5 : 3,
      color: "#ffffff",
      weight: 1,
      fillColor: cleStructurant ? COULEUR_STRUCTURANT : COULEUR_VOISIN,
      fillOpacity: 1,
    })
      .bindTooltip(echapper(voisin.nom))
      .bindPopup(
        `<strong>${echapper(voisin.nom)}</strong><br>` +
          (cleStructurant
            ? "Voisin structurant : relie des nodes Tchiniss qui ne s'entendent pas directement"
            : "Voisin direct hors réseau Tchiniss") +
          `<br>${lienAnalyzer(cle)}`
      );
    pointsVoisins.set(cle, point);
  });

  (donnees.liens_externes || []).forEach((lien) => {
    const relais = relaisParId.get(lien.a);
    const voisin = voisinParCle.get(lien.voisin);
    if (!relais || !voisin) return;

    const dansLesDeuxSens = lien.a_entend_voisin > 0 && lien.voisin_entend_a > 0;
    const cleStructurant = structurants.has(lien.voisin) && dansLesDeuxSens;
    const trait = L.polyline(
      [
        [relais.position.lat, relais.position.lon],
        [voisin.lat, voisin.lon],
      ],
      {
        color: cleStructurant ? COULEUR_STRUCTURANT : COULEUR_VOISIN,
        weight: cleStructurant ? 2 : 1,
        opacity: cleStructurant ? 0.9 : 0.6,
        dashArray: dansLesDeuxSens ? null : "2 4",
        derriere: true,
      }
    ).bindTooltip(
      [
        `<strong>${echapper(relais.nom)}</strong> &harr; <strong>${echapper(voisin.nom)}</strong>`,
        `${echapper(relais.nom)} entend ${echapper(voisin.nom)} : ${lien.a_entend_voisin} paquets`,
        `${echapper(voisin.nom)} entend ${echapper(relais.nom)} : ${lien.voisin_entend_a} paquets`,
        `Sur les ${donnees.fenetre_jours} derniers jours`,
      ].join("<br>"),
      { sticky: true }
    );
    traitsExternes.push({ a: lien.a, cle: lien.voisin, trait });
  });
}

function chargerLiens(relaisParId) {
  ["afficher-liens", "afficher-structurants", "afficher-voisins"].forEach((id) =>
    document.getElementById(id)?.addEventListener("change", appliquerFiltres)
  );
  fetch("data/liens.json")
    .then((reponse) => (reponse.ok ? reponse.json() : null))
    .then((donnees) => {
      if (donnees && Array.isArray(donnees.liens)) dessinerLiens(donnees, relaisParId);
    })
    .catch(() => {});
}

function metresParPixel(latitude, zoom) {
  return (156543.03392 * Math.cos((latitude * Math.PI) / 180)) / Math.pow(2, zoom);
}

function ajusterRayonsVisibles() {
  const zoom = carteLeaflet.getZoom();
  entrees.forEach(({ cercle, rayonBase }) => {
    const latlng = cercle.getLatLng();
    const rayonMin = RAYON_MIN_PIXELS * metresParPixel(latlng.lat, zoom);
    cercle.setRadius(Math.max(rayonBase, rayonMin));
  });
}

function initCarte(listeRelais) {
  carteLeaflet = L.map("map");

  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    maxZoom: 19,
  }).addTo(carteLeaflet);

  const points = [];
  entrees = [];

  const relaisParId = construireIndexParId(listeRelais);
  const sites = regrouperParSite(listeRelais);

  sites.forEach((membres) => {
    const { lat, lon } = membres[0].position;
    const rayon = Math.max(...membres.map((r) => r.position.rayon_m || RAYON_PAR_DEFAUT_M));
    const ponte = groupeEstPonte(membres, relaisParId);
    const couleur = ponte ? COULEUR_SITE_MULTIPLE : couleurRelais(membres[0]);
    const statutBridge = ponte ? statutPrioritaire(membres) : null;
    const couleurStatutBridge = statutBridge ? STATUT_COULEURS[statutBridge] : null;

    const cercle = L.circle([lat, lon], {
      radius: rayon,
      color: couleurStatutBridge || "#ffffff",
      weight: couleurStatutBridge ? 4 : membres.length > 1 ? 2.5 : 1.5,
      opacity: 0.9,
      fillColor: couleur,
      fillOpacity: 0.55,
    });

    const centre = L.circleMarker([lat, lon], {
      radius: 4,
      color: "#ffffff",
      weight: 1.5,
      fillColor: couleurStatutBridge || couleur,
      fillOpacity: 1,
    });

    const couche = L.featureGroup([cercle, centre])
      .addTo(carteLeaflet)
      .bindPopup(contenuPopupSite(membres, relaisParId), { maxWidth: 420, minWidth: 280 });

    entrees.push({ membres, cercle, couche, rayonBase: rayon });
    points.push([lat, lon]);
  });

  dessinerLiaisonsBridge(listeRelais, relaisParId);
  carteLeaflet.on("zoomend", ajusterRayonsVisibles);

  if (points.length > 0) {
    carteLeaflet.fitBounds(points, { padding: [40, 40], maxZoom: 13 });
  } else {
    carteLeaflet.setView([50.6326, 5.5797], 10);
  }
  ajusterRayonsVisibles();

  construireFiltres(listeRelais);
  chargerLiens(relaisParId);
}

fetch("data/relais.json")
  .then((reponse) => {
    if (!reponse.ok) throw new Error("Réponse HTTP " + reponse.status);
    return reponse.json();
  })
  .then(initCarte)
  .catch((erreur) => {
    console.error("Erreur de chargement des relais :", erreur);
    afficherErreur("Impossible de charger les données des relais.");
  });
