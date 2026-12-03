"""Génère data/liens.json : qui entend qui en direct (0 hop) autour de nos nodes, d'après l'analyzer ON8AR."""

import json
import sys
import time
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

API = "https://analyzer.on8ar.eu/api"
JOURS = 7
USER_AGENT = "tchiniss.net-carte (contact: ping@lghs.be)"
ROLES_VOISINS = {"repeater", "room"}
RACINE = Path(__file__).resolve().parent.parent


def lire_json(url):
    requete = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(requete, timeout=30) as reponse:
        return json.load(reponse)


def main():
    relais = json.loads((RACINE / "data/relais.json").read_text(encoding="utf-8"))
    id_par_cle = {r["cle_publique"]: r["id"] for r in relais if r.get("cle_publique")}

    # (id_a, id_b) trié -> {id: nombre de paquets que ce node a entendus de l'autre}
    paires = {}
    externes = {}  # (id_nous, cle_voisin) -> {"nous_entendons": n, "il_entend": n}
    voisins = {}

    for cle, id_node in id_par_cle.items():
        try:
            reach = lire_json(f"{API}/nodes/{cle}/reach?days={JOURS}")
        except Exception as erreur:
            print(f"{id_node} : échec ({erreur})", file=sys.stderr)
            continue

        for lien in reach.get("links", []):
            cle_voisin = lien.get("pubkey")
            entend, entendu = lien.get("we_hear", 0), lien.get("they_hear", 0)
            id_voisin = id_par_cle.get(cle_voisin)

            if id_voisin:
                if id_voisin == id_node:
                    continue
                paire = tuple(sorted((id_node, id_voisin)))
                compte = paires.setdefault(paire, {})
                compte[id_node] = max(compte.get(id_node, 0), entend)
                compte[id_voisin] = max(compte.get(id_voisin, 0), entendu)
                continue

            if lien.get("role") not in ROLES_VOISINS or not lien.get("lat") or not lien.get("lon"):
                continue
            voisins[cle_voisin] = {
                "cle": cle_voisin,
                "nom": lien.get("name") or cle_voisin[:8],
                "role": lien.get("role"),
                "lat": round(lien["lat"], 3),
                "lon": round(lien["lon"], 3),
            }
            compte = externes.setdefault((id_node, cle_voisin), {"nous_entendons": 0, "il_entend": 0})
            compte["nous_entendons"] = max(compte["nous_entendons"], entend)
            compte["il_entend"] = max(compte["il_entend"], entendu)
        time.sleep(1)

    liens = []
    for (a, b), compte in sorted(paires.items()):
        a_entend_b, b_entend_a = compte.get(a, 0), compte.get(b, 0)
        if a_entend_b or b_entend_a:
            liens.append({"a": a, "b": b, "a_entend_b": a_entend_b, "b_entend_a": b_entend_a})

    liens_externes = [
        {"a": id_node, "voisin": cle_voisin, "a_entend_voisin": c["nous_entendons"], "voisin_entend_a": c["il_entend"]}
        for (id_node, cle_voisin), c in sorted(externes.items())
        if c["nous_entendons"] or c["il_entend"]
    ]

    sortie = {
        "genere_le": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "fenetre_jours": JOURS,
        "source": "https://analyzer.on8ar.eu",
        "liens": liens,
        "voisins": sorted(voisins.values(), key=lambda v: v["nom"]),
        "liens_externes": liens_externes,
    }
    (RACINE / "data/liens.json").write_text(
        json.dumps(sortie, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    print(f"{len(liens)} liens internes, {len(voisins)} voisins extérieurs, {len(liens_externes)} liens externes")


if __name__ == "__main__":
    main()
