"""Génère data/liens.json : qui entend qui parmi nos nodes, d'après l'analyzer ON8AR."""

import json
import sys
import time
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

API = "https://analyzer.on8ar.eu/api"
JOURS = 7
USER_AGENT = "tchiniss.net-carte (contact: ping@lghs.be)"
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
    for cle, id_node in id_par_cle.items():
        try:
            reach = lire_json(f"{API}/nodes/{cle}/reach?days={JOURS}")
        except Exception as erreur:
            print(f"{id_node} : échec ({erreur})", file=sys.stderr)
            continue
        for lien in reach.get("links", []):
            id_voisin = id_par_cle.get(lien.get("pubkey"))
            if not id_voisin or id_voisin == id_node:
                continue
            paire = tuple(sorted((id_node, id_voisin)))
            entendu = paires.setdefault(paire, {})
            entendu[id_node] = max(entendu.get(id_node, 0), lien.get("we_hear", 0))
            entendu[id_voisin] = max(entendu.get(id_voisin, 0), lien.get("they_hear", 0))
        time.sleep(1)

    liens = []
    for (a, b), entendu in sorted(paires.items()):
        a_entend_b, b_entend_a = entendu.get(a, 0), entendu.get(b, 0)
        if a_entend_b == 0 and b_entend_a == 0:
            continue
        liens.append({"a": a, "b": b, "a_entend_b": a_entend_b, "b_entend_a": b_entend_a})

    sortie = {
        "genere_le": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "fenetre_jours": JOURS,
        "source": "https://analyzer.on8ar.eu",
        "liens": liens,
    }
    (RACINE / "data/liens.json").write_text(
        json.dumps(sortie, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    print(f"{len(liens)} liens écrits dans data/liens.json")


if __name__ == "__main__":
    main()
