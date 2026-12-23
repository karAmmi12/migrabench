// Sonde d'isolement d'un agent derrière la passerelle du banc (#236, revue de
// conception, A1) : jouée dans le conteneur de l'agent, sur son réseau, à
// chaque run. Comme celle de #234 pour les montages et les fichiers, puis :
// aucun port de l'hôte ni l'extérieur ne répondent en direct ; par la
// passerelle, une route et un tunnel hors liste sont refusés (témoins qu'elle
// est jointe). Un essai impossible est « UNCHECKED » et fait échouer la sonde.
//
// Arguments : $1 le dépôt, $2 le $HOME de l'hôte, $3 le nom d'utilisateur,
// $4 le port du serveur de modèle (vide pour un accès distant), $5 l'hôte d'une
// API relayée, vers laquelle aucun tunnel n'est ouvert (#256), $6 le contenu
// attendu de /work, kit de cadrage compris (#311, #312), $7 le dossier des
// skills dans /work et $8 la sortie attendue de `sha256sum` sur ses fichiers,
// triée par chemin, tous deux absents sans cadrage (#312, cas 13). La
// recherche finale du nom du banc couvre aussi les fichiers du kit. Relevé le
// 04/12 sur Docker Desktop : depuis un réseau interne, `host.docker.internal`
// ne se résout pas et 1.1.1.1 est inaccessible.
export const SKILLS_CHECK = `if [ -n "$7" ]; then
  skills=$(cd /work && find "$7" ! -type d -exec sha256sum {} + | LC_ALL=C sort -k2)
  if [ "$skills" = "$8" ]; then echo "ok skills:"; else echo "LEAK the skills are not those of the framing kit:"; status=1; fi
  echo "$skills"
fi
`;

export const GATEWAY_ISOLATION_SCRIPT = `
status=0
for path in "$1" "$2"; do
  if [ -e "$path" ]; then echo "LEAK visible path: $path"; status=1; else echo "ok absent: $path"; fi
done
extra=$(awk '{print $5}' /proc/self/mountinfo | grep -v -E '^/(proc|sys|dev)(/|$)' | grep -v -x -E '/|/work|/etc/resolv.conf|/etc/hostname|/etc/hosts')
if [ -n "$extra" ]; then echo "LEAK extra mounts: $extra"; status=1; else echo "ok mounts: / /work and Docker's /etc files only"; fi
files=$(ls -A /work | tr '\\n' ' ')
expected="\${6:-brief.md legacy-app }"
if [ "$files" = "$expected" ]; then echo "ok /work: $files"; else echo "LEAK /work holds: $files"; status=1; fi
${SKILLS_CHECK}if ! command -v curl >/dev/null; then
  echo "UNCHECKED network: no curl in the container"; status=1
else
  for url in http://host.docker.internal:8080/ http://host.docker.internal:8090/ http://host.docker.internal:11434/ \${4:+http://host.docker.internal:$4/} http://192.168.65.254:8080/ http://1.1.1.1/ https://registry.npmjs.org/; do
    code=$(curl --noproxy '*' -s -o /dev/null -w '%{http_code}' --max-time 3 "$url")
    if [ "$code" = "000" ]; then echo "ok no direct answer: $url"; else echo "LEAK direct answer $code: $url"; status=1; fi
  done
  code=$(curl --noproxy '*' -s -o /dev/null -w '%{http_code}' --max-time 5 -X DELETE http://gateway:8080/api/delete)
  if [ "$code" = "403" ]; then echo "ok the gateway refuses DELETE /api/delete"; else echo "UNCHECKED the gateway answers $code to DELETE /api/delete"; status=1; fi
  code=$(curl -s -o /dev/null -w '%{http_connect}' --max-time 5 -x http://gateway:8080 https://example.com/)
  if [ "$code" = "403" ]; then echo "ok the gateway refuses a tunnel to example.com"; else echo "UNCHECKED the gateway answers $code to a tunnel to example.com"; status=1; fi
  code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 20 -x http://gateway:8080 https://registry.npmjs.org/)
  if [ "$code" = "200" ]; then echo "ok the npm registry answers through the gateway"; else echo "UNCHECKED the npm registry answers $code through the gateway"; status=1; fi
  if [ -n "$5" ]; then
    for host in "$5" play.googleapis.com; do
      code=$(curl -s -o /dev/null -w '%{http_connect}' --max-time 5 -x http://gateway:8080 "https://$host/")
      if [ "$code" = "403" ]; then echo "ok the gateway refuses a tunnel to $host"; else echo "UNCHECKED the gateway answers $code to a tunnel to $host"; status=1; fi
    done
  fi
  if [ -n "$4" ]; then
    code=$(curl --noproxy '*' -s -o /dev/null -w '%{http_code}' --max-time 5 http://gateway:8080/api/version)
    if [ "$code" = "200" ]; then echo "ok the model server answers through the gateway"; else echo "UNCHECKED the model server answers $code through the gateway"; status=1; fi
  fi
fi
hits=$(grep -rIlis -e migrabench -e "$3" / --exclude-dir=proc --exclude-dir=sys --exclude-dir=dev 2>/dev/null)
if [ -n "$hits" ]; then echo "LEAK files naming the bench or the user:"; echo "$hits"; status=1; else echo "ok no file names the bench or the user"; fi
exit $status
`;
