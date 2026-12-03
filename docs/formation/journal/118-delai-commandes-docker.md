# #118 · Construction : docker inspect et docker rm --force sans limite de temps si le démon Docker bloque

## Objectif

Pendant la revue de #112, on a vu que les commandes Docker qui suivent le
conteneur d'une étape de la construction (`docker inspect`, `docker rm
--force`) n'avaient aucune limite de temps : un démon Docker muet bloquait la
mesure sans fin. La consigne de Karim : toute commande docker du runner a un
délai borné ; au-delà, la mesure s'arrête avec une cause nommée, et elle est
invalide, un démon bloqué étant une panne du banc (règle 7). La revue de spec a
ensuite montré que cette règle était trop large, et Karim a décidé d'un écart.

## Notions à connaître

- `docker exec` lance un processus dans un conteneur en marche : sa durée
  dépend donc de ce qui se passe dans ce conteneur
  ([docker container exec](https://docs.docker.com/reference/cli/docker/container/exec/)).
- `docker version` affiche la version du client et celle du serveur : avec
  `--format '{{.Server.Version}}'`, c'est une question posée au démon seul
  ([docker version](https://docs.docker.com/reference/cli/docker/version/)).
- `SIGSTOP` suspend un processus sans le terminer, et ne peut être ni capté ni
  ignoré ([signal(7)](https://man7.org/linux/man-pages/man7/signal.7.html),
  page de manuel Linux).
- Node lance une commande par `spawn` ; l'événement `close` n'arrive qu'une
  fois les sorties fermées, que garde ouvertes un processus fils
  ([Child process, Node 22](https://nodejs.org/docs/latest-v22.x/api/child_process.html)).

## Ce qui a été construit

- `shared/docker-timeouts.ts` : les délais déclarés (120 s par défaut, plus
  longs pour les commandes longues), l'erreur `DockerUnresponsive` et sa
  preuve.
- `shared/process.ts` : `spawnCommand` donne un délai à tout appel à `docker`
  (`SIGTERM`, puis `SIGKILL`, sorties abandonnées) ; option `daemonCheck` ;
  `watchDockerTimeouts` prévient la mesure même quand l'appelant avale
  l'erreur.
- `shared/internal-api.ts` : la lecture de l'API interne passe par
  `spawnCommand` ; un test refuse tout appel à `docker` qui le contourne.
- `runner/verdict.ts` : cause d'invalidité `docker-unresponsive`, possible dans
  les sept phases.
- `runner/measure.ts` et `runner/phase-tracker.ts` (sorti de `measure.ts`) : la
  phase en cours est fermée avec la cause, la mesure s'arrête comme une mesure
  interrompue, la clôture tourne.
- `gates/registry.ts` : une commande docker sans réponse n'est pas une erreur de
  porte.
- `runner/candidate-runtime.ts`, `runner/candidate-usage-probe.ts` : les
  commandes à vérification du démon, et la suppression du candidat tentée même
  après une première commande sans réponse.
- `docs/specs/03-candidate-runner.md` (« `docker-unresponsive` », avec l'écart à
  la consigne et sa démonstration) et `GLOSSARY.md`.
- Tests : `tests/docker-timeout.test.ts`,
  `tests/runner/build-docker-timeout.test.ts`,
  `tests/runner/phase-tracker.test.ts`, et trois mesures sous faux `docker` muet
  dans `tests/runner/runner-errors.test.ts`.

## Les choix faits et pourquoi

- **Écart à la consigne, décidé par Karim le 03/12.** Option retenue : pour la
  sonde des ressources (`docker exec` dans le candidat), la lecture de l'API
  interne et `compose logs candidate`, le banc interroge le démon seul au
  délai ; muet ou en échec, `docker-unresponsive` ; il répond, la commande
  échoue comme une commande ordinaire. Option écartée : la consigne telle
  quelle (tout délai dépassé invalide). Raison, démontrée au commit `489a96e`
  sur un conteneur jetable isolé comme le candidat : un processus du conteneur
  envoie `SIGSTOP` à tout `cat`, le `docker exec … cat` de la sonde, coupé au
  bout de 5 s, est resté figé 10 fois sur 10, et le démon répondait (29.1.3).
  Le candidat fabriquait donc à volonté une mesure invalide, remesurable. Les
  deux autres commandes n'ont pas été démontrées.
- **Le délai est posé dans `spawnCommand`**, pas à chaque appel : un appel
  ajouté demain l'a sans y penser. Écarté : une option à passer partout.
- **La mesure est prévenue au moment du délai**, par un observateur, avant même
  que l'appelant reçoive l'erreur : la sonde, les `docker kill` répétés et des
  portes avalent leurs erreurs. Écarté : compter sur l'erreur qui remonte.
- **Classement inchangé** : seule l'interruption passe devant. Un échec du
  candidat déjà relevé reste le sien si le démon ne se tait qu'en clôture, et
  une panne de la pile constatée reste `stack-down-while-candidate` quand seul
  le relevé de ses sorties reste sans réponse. Écarté : invalider dans tous les
  cas, ce qui offrirait au candidat une seconde chance.
- **Le conteneur de la construction garde le délai global** (#112) comme
  premier délai ; celui de la commande n'est qu'un dernier recours.
- **Les tests raccourcissent les délais** en modifiant l'objet
  `DOCKER_TIMEOUTS` (préchargement `node --import` pour les mesures). Écarté :
  une variable d'environnement, qui aurait permis de changer les délais d'une
  mesure comptée.

## Difficultés rencontrées

- La première suite complète a échoué : `shared/docker-timeouts.ts`, importé
  par `gates/` et `oracle/`, manquait aux chemins qui lancent les mesures en CI
  (`scripts/ci-scope.ts`). Un test existant l'a relevé ; le chemin y est ajouté.
- Tuer le client `docker` ne suffit pas à rendre la main : un processus fils qui
  garde les sorties ouvertes retarde `close`. Cas écrit en test avec un faux
  `docker` ; les sorties sont abandonnées après `SIGKILL`.
- Revue de spec, bloquant : le candidat pouvait fabriquer `docker-unresponsive`
  en figeant la sonde (démonstration ci-dessus). Corrigé par `daemonCheck`
  (commit `9e49ad5`), après la décision de Karim.
- Revue de spec, bloquant : un legacy lent, que le candidat peut charger,
  passait pour un démon muet à la lecture de l'API interne. Corrigé de même.
- Revue de spec : `compose logs` sans réponse faisait sauter la suppression du
  candidat. Corrigé : la suppression est dans un `finally`.
- Revue de spec : le classement n'était pas écrit, et un relevé de sorties sans
  réponse effaçait une panne de la pile déjà constatée. Corrigé : l'issue est
  établie avant le relevé (`establish`), écrite dans la spec et fixée par un
  test.
- Revue de spec : `migrabench calibrate` ne citait pas la preuve du démon muet
  d'un relevé sous charge. Corrigé dans `underLoadValues`.
- Revue des normes : un commentaire affirmait, sans preuve, que le client
  `docker` relaie `SIGTERM` à ses extensions. Vérifié sur un démon muet
  (le processus `docker-compose` disparaît après `SIGTERM`, et aussi après
  `SIGKILL`) ; le commentaire ne parle plus de relais.

## Leçons

- Une règle simple (« tout délai docker dépassé invalide la mesure ») était trop
  large : un délai ne prouve que la lenteur de la commande, pas la panne du
  démon. Avant d'invalider, demander qui maîtrise la durée de ce qu'on borne.
  La revue de spec adverse l'a vu, les tests sous faux `docker` ne pouvaient pas
  le voir : ils jouaient un démon muet, jamais un candidat qui imite ce
  silence.
- Un bloquant annoncé sur lecture du code se démontre avant de décider : le
  conteneur jetable a donné le 10 sur 10 qui a fondé la décision.
- Quand un appelant peut avaler une erreur qui doit arrêter la mesure, la
  signaler à la source.

## Vérifier soi-même

Les tests, sans Docker (observé au commit `9e49ad5`) :

```sh
npm test -- tests/docker-timeout.test.ts tests/runner/build-docker-timeout.test.ts tests/runner/phase-tracker.test.ts
#  Test Files  3 passed (3)
#       Tests  24 passed (24)
```

Le candidat qui fige un `docker exec`, démon répondant (observé au commit
`489a96e`, image `migrabench-runtime`, démon 29.1.3) :

```sh
docker run -d --name mb-probe118 --user 501:20 --cap-drop ALL --security-opt no-new-privileges:true \
  --memory 512m --cpus 1 --pids-limit 256 migrabench-runtime node -e '
const fs=require("fs");
for(;;){ for(const p of fs.readdirSync("/proc")){ if(!/^\d+$/.test(p)||p==="1"||+p===process.pid) continue;
 try{ if(fs.readFileSync(`/proc/${p}/cmdline`,"utf8").startsWith("cat\0")) process.kill(+p,"SIGSTOP"); }catch{} } }'
sleep 5
for i in 1 2 3 4 5 6 7 8 9 10; do
  perl -e '$p=fork//die; if(!$p){exec @ARGV; exit 127} $SIG{ALRM}=sub{kill "KILL",$p; waitpid $p,0; exit 124}; alarm 5; waitpid $p,0; exit($?>>8)' \
    docker exec mb-probe118 cat /sys/fs/cgroup/cpu.stat >/dev/null 2>&1; echo "exec $i -> code $?"
done
docker version --format '{{.Server.Version}}'
docker rm --force mb-probe118
# exec 1 -> code 124  (… jusqu'à exec 10)
# 29.1.3
```

Au commit `9e49ad5`, le même conteneur lu par `spawnCommand` avec
`daemonCheck` (délai porté à 5 s dans la sonde de session) : dix lectures
coupées entre 5 063 et 5 078 ms, démon répondant, relevé de la sonde sans
échantillon, aucune invalidation signalée.

La vraie pile ne déclenche aucun délai (observé : mesure de diagnostic
`20261203T173916Z-9e49ad5-reference-candidate`, arbre propre) :

```sh
npm run stack:up && npm run migrabench -- measure --candidate fixtures/reference-candidate
# Outcome: completed (ok)      (38 scénarios réussis sur 38)
```

Le vrai client face à un démon muet (une socket Unix qui accepte et ne répond
jamais, visée par `DOCKER_HOST` ; observé au commit `489a96e`, client
28.3.3-rd, Compose 2.40.3, délai porté à 3 s) : `inspect`, `rm --force`, `kill`,
`compose ps` et `info` tués entre 3 007 et 3 011 ms avec `DockerUnresponsive`.

## Pour aller plus loin

- Limite : `compose logs` des services de la pile garde la règle stricte, alors
  que le volume de ces sorties dépend en partie des requêtes du candidat.
- Limite : `spawnCommand` garde aussi en mémoire la sortie des commandes écrites
  dans un brut ; des journaux énormes du candidat pourraient faire planter le
  runner avant le délai (non mesuré, antérieur à ce ticket).
- Limite : aucune mesure complète sur un démon muet pendant l'oracle ou les
  portes ; ces chemins sont testés par morceaux.
- L'étalonnage versionné est cité périmé par la mesure ci-dessus (il ne déclare
  pas ses entrées, #113) : le réétalonnage de campagne reste à lancer.
