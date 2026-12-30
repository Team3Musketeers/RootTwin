# Kit de terrain : une vraie machine, un vrai technicien

Deux choses manquent à RootTwin, et aucun code ne peut les donner : un essai sur **une machine réelle** et l'avis d'**une personne du métier**.
Comptez une heure pour la première et vingt minutes pour la seconde. Les cases vides se remplissent à la main. **Rien ne s'invente :** une case vide reste vide.

---

# A. Essai sur une machine réelle (1 heure)

**Ce que l'essai montre :** l'agent qui veille dans la salle de contrôle remarque un changement sur une machine que personne n'a simulée.
**Ce qu'il ne montre pas :** le nom de la pièce, ni le temps qui reste. Un téléphone entend tout le local, pas seulement la machine.

### Matériel

- Un ventilateur de table **avec sa grille**, ou un petit moteur, une pompe d'aquarium, une hotte
- Un téléphone ou un portable, avec la page <https://team3musketeers.github.io/RootTwin/?ops=listen&lang=fr>
- Une feuille de papier, un chronomètre, une deuxième personne, un local calme

### Sécurité

- La grille reste en place. **Rien ne passe à travers, rien ne touche les pales.** La feuille se tient dans le souffle, à 20 cm devant la grille.
- On n'ouvre pas la machine, on ne touche à aucun fil, on ne bloque pas le moteur.
- Dans un atelier : seulement avec la personne responsable, derrière le marquage au sol, et la machine reste entre ses mains.

### Déroulement

1. Poser le téléphone à 30 cm de la machine, sur un autre support qu'elle. Il ne bouge plus.
2. Mettre la machine en marche et attendre deux minutes.
3. Toucher « Écouter », autoriser le micro, se taire 25 secondes : l'agent apprend.
4. Faire les dix essais ci-dessous, **dans l'ordre tiré au sort**. La deuxième personne agit, la première regarde seulement l'écran.
5. Entre deux essais : retirer la feuille, attendre que l'écran dise de nouveau « Normal ».

Dix essais : cinq fois la feuille dans le souffle pendant 20 secondes, cinq fois **rien du tout** pendant 20 secondes. Les cinq « rien » comptent autant que les autres : sans
eux, on ne sait pas si l'agent crie toujours. Pour l'ordre, mélanger dix bouts de papier.

| Essai | Feuille ou rien ? | L'agent a-t-il parlé ? | Après combien de secondes ? | Bande affichée |
|---|---|---|---|---|
| 1 | | | | |
| 2 | | | | |
| 3 | | | | |
| 4 | | | | |
| 5 | | | | |
| 6 | | | | |
| 7 | | | | |
| 8 | | | | |
| 9 | | | | |
| 10 | | | | |

Machine : ______________ Téléphone : ______________ Date et lieu : ______________

**Résultat :** entendu ___ fois sur 5. Fausses alarmes ___ sur 5. Délai médian : ___ secondes.

### Ce qu'on peut dire ensuite

- « Sur un vrai ventilateur, l'agent a remarqué ___ changements sur 5, avec ___ fausses alarmes sur 5. » C'est tout, et c'est honnête.
- **Pas** « il a trouvé une panne » : une feuille n'est pas une panne.
- Un mauvais résultat se dit aussi. Il répond mieux à la question « et dans la réalité ? » que pas de résultat.

Filmer un essai en entier, sans coupure, l'écran et la machine sur la même image. Vingt secondes suffisent pour la finale. Garder la feuille remplie en photo.

### Si cela ne marche pas

| Ce qui se passe | Quoi faire |
|---|---|
| Il parle sans arrêt | La pièce est bruyante, ou quelqu'un parle. Toucher « Réapprendre » dans le calme |
| Il ne dit jamais rien | Rapprocher le téléphone à 15 cm, prendre la vitesse la plus forte |
| Pas de micro | La page a besoin de `https` : prendre l'adresse en ligne, pas l'adresse du portable dans le réseau |

---

# B. Entretien avec une personne de la maintenance (20 minutes)

**À qui demander :** technicien, chef d'équipe, responsable maintenance, formateur en lycée technique ou en BTS maintenance. Une seule personne suffit, trois valent mieux.

**Règle :** les quinze premières minutes, on ne montre rien et on n'explique rien. Sinon on n'entend que de la politesse.

### Message pour demander

> Bonjour, nous sommes trois étudiants et nous préparons la finale d'un concours sur la maintenance. Nous ne vendons rien. Est-ce que vous auriez vingt minutes pour nous raconter
> votre dernière panne ? Nous voulons savoir si notre idée tient debout, et un « non » nous aide autant qu'un « oui ».

### Les questions

1. Racontez-moi la dernière panne qui a arrêté la production. Que s'est-il passé, heure par heure ?
2. Qui l'a remarquée, et comment ? Avec le recul, y avait-il un signe avant ?
3. Qu'est-ce qui a pris le plus de temps : trouver la cause, trouver la pièce, trouver la personne, ou réparer ?
4. Combien de machines une personne surveille-t-elle ? Combien de fois passe-t-on devant chaque pièce ?
5. Que coûte une heure d'arrêt chez vous ? Un ordre de grandeur suffit. (Voir le calcul ci-dessous.)
6. Avez-vous déjà des capteurs ou des alarmes ? Que faites-vous quand une alarme sonne pour rien ?
7. Qu'avez-vous déjà essayé pour voir les pannes venir ? Pourquoi cela a-t-il marché, ou non ?

*Maintenant seulement, montrer l'histoire « Le roulement silencieux » (2 minutes, sans commentaire).*

8. Qu'est-ce qui est faux ou naïf là-dedans ?
9. À quel moment auriez-vous refusé le plan des agents ?
10. Que faudrait-il pour que vous le laissiez tourner six semaines à côté de vous, sans agir ?

### Calculer le coût d'une heure d'arrêt, ensemble

| | Leur chiffre |
|---|---|
| Pièces par heure × marge par pièce | |
| + personnes qui attendent × coût horaire | |
| + rebuts au redémarrage | |
| + pénalité de retard, si elle existe | |
| **= une heure d'arrêt** | |

Avec ce chiffre, la première table de [BUSINESS_MODEL.md](BUSINESS_MODEL.md), section 3, donne la réponse à « quand est-ce rentable ? ».

### Demander l'accord, à la fin

> « Est-ce que nous pouvons citer cette phrase devant le jury ? Avec votre nom, seulement votre métier, ou pas du tout ? »

| | |
|---|---|
| Phrase, mot pour mot, relue par la personne | |
| Citer avec : nom / métier seul / rien | |
| Entreprise nommée : oui / non | |
| Date | |

Sans accord, pas de citation. Pas de photo d'atelier sans autorisation.

### Où mettre les réponses

- **La phrase** : sur la diapositive de la question du jury, à la place de notre propre phrase.
- **Le coût d'une heure** : à la place de notre exemple à 4 000 € dans la diapositive sur le modèle économique.
- **La critique** (question 8) : dans [PROTOTYPE_LIMITS.md](PROTOTYPE_LIMITS.md). Devant le jury, « un technicien nous a dit que… et nous avons changé… » vaut plus qu'un compliment.
