# Fixture du scan de `site/` (#240)

- `clean/public.html` : copie exacte de `site/public.html` au commit
  `1e46fb6` (`git show 1e46fb6:site/public.html`), page produite par
  `migrabench report` sur la campagne de démonstration `20261203-25755f0`.
  Sert de témoin propre : aucun motif, et ses deux `@media` ne sont pas des
  adresses.
- `leaky/public.html` : la même page, avec un bloc « Témoins du scan »
  inséré avant `</main>` (lignes 135 à 150), écrit pour ce test. Il porte
  chaque motif de la spec en clair, et chaque famille encodée en entités HTML,
  en `%xx` et en `\uXXXX` (dans un `<script type="application/json">`),
  des entités numériques sans `;` (que Chromium décode), plus
  deux encodages doubles que le scan, qui ne décode qu'une fois, ne doit pas
  voir.

Toutes les valeurs sont fictives :
- adresses sur `example.org`, domaine réservé aux exemples (RFC 2606,
  section 3) ;
- nom de session `zoemartin` et adresse du compte de campagne
  `campagne.temoin@example.org`, passés au scan par le test ;
- jetons courts et visiblement faux (`ghp_FAUXJETON`…), loin du format des
  vrais jetons, pour ne pas déclencher la protection des push de GitHub.
