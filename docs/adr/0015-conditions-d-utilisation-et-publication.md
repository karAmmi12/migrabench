# Conditions d'utilisation et publication

Décisions de Karim, consignées le 12/12/2026 dans #240. Complète l'ADR 0012.

**Ce document n'est pas un avis juridique.** Il dit ce que le projet a lu, ce
qu'il en a compris et ce qu'il a décidé.

## Contexte

Le dépôt est déjà public. La décision ne porte donc pas sur l'ouverture du
code ni des mesures, mais sur **GitHub Pages** (#243) et sur la **diffusion**
de la page et du guide.

## Clauses lues

Tableau de la note du 11/12/2026 : pages lues ce jour-là par des agents de
lecture. Citations retrouvées mot pour mot sur les pages officielles le
12/12/2026.

**C** : compatible à la lecture du projet. **V** : doute qui reste ouvert.
Aucun cas bloquant n'a été relevé dans la note.

| # | Clause | Texte | Source | Lecture |
|---|---|---|---|---|
| A1 | Non commercial (§ 11) | « will not use our Services for any commercial or business purposes » | [consumer-terms](https://www.anthropic.com/legal/consumer-terms) | V : vise l'usage du service, pas la réutilisation par des tiers (MIT, CC BY). Décision 1. |
| A2 | Accès automatisé (§ 3) | « Except when you are accessing our Services via an Anthropic API Key » ; « through automated or non-human means, whether through a bot, script » ; `setup-token` : « For CI pipelines, scripts, or other environments » | [consumer-terms](https://www.anthropic.com/legal/consumer-terms), [authentication](https://code.claude.com/docs/en/authentication) | V : la permission explicite reste une inférence ; [legal-and-compliance](https://code.claude.com/docs/en/legal-and-compliance) réserve l'OAuth à l'« ordinary use ». Décision 2. |
| A3 | Usage ordinaire | « assume ordinary, individual usage of Claude Code and the Agent SDK » | [legal-and-compliance](https://code.claude.com/docs/en/legal-and-compliance) | C avec doute : porte sur les limites annoncées, ce n'est pas une interdiction. |
| A4 | Propriété des sorties (§ 4) | « we assign to you all our right, title, and interest (if any) in Outputs » | [consumer-terms](https://www.anthropic.com/legal/consumer-terms) | C : la cession dépend du respect des conditions (« Subject to your compliance »), donc de A1 et A2. |
| A5 | Benchmark, publication de résultats | rien trouvé | [consumer-terms](https://www.anthropic.com/legal/consumer-terms), [aup](https://www.anthropic.com/legal/aup), [legal-and-compliance](https://code.claude.com/docs/en/legal-and-compliance) | C : l'absence de clause ne vaut pas une permission. |
| A6 | Concurrence (§ 3) | « To develop any products or services that compete with our Services » | [consumer-terms](https://www.anthropic.com/legal/consumer-terms) | C : un banc de mesure, ni agent ni modèle ; « compete » n'est pas défini. |
| A7 | Entraînement | « develop or train any artificial intelligence or machine learning algorithms or models » ; « Use outputs to train an AI model » | [consumer-terms](https://www.anthropic.com/legal/consumer-terms), [aup](https://www.anthropic.com/legal/aup) | C : aucun entraînement ; ces clauses engagent l'utilisateur, pas les tiers. |
| A8 | Réputation (§ 3) | « that we reasonably consider exposes us » … « including reputational harms » | [consumer-terms](https://www.anthropic.com/legal/consumer-terms) | V : laissée à l'appréciation d'Anthropic ; aucun texte ne dit si une publication en relève. Décision 6. |
| A9 | Attribution | « submit AI-assisted work without proper permission or attribution » | [aup](https://www.anthropic.com/legal/aup) | C : outil et modèle nommés ; page et guide écrits avec Claude. Décision 7. |
| A10 | Agents | « Agentic use cases must comply with the Usage Policy. » | [aup](https://www.anthropic.com/legal/aup) | C : génération de code, dans un conteneur isolé. |
| G1 | Usage professionnel | « for professional or business purposes, not for consumer use » | [Gemini API](https://aistudio.google.com/docs/terms) | V : en tension avec A1. Décision 1. |
| G2 | Données de l'offre gratuite | « Google uses the content you submit » ; pour l'EEE, la Suisse et le Royaume-Uni, les règles des services payants « apply to all Services » | [Gemini API](https://aistudio.google.com/docs/terms) | Tranché : la phrase de la page est corrigée. Décision 3. |
| G3 | EEE : services payants seulement | « You may use only Paid Services when making API Clients available to users in the European Economic Area, Switzerland, or the United Kingdom » | [Gemini API](https://aistudio.google.com/docs/terms) | V : le texte ne dit pas si le banc publié est un « API Client » mis à disposition. Décision 4 ; signalé aux entreprises dans `docs/campagne-entreprise.md`. |
| G4 | Confirmations humaines | « You will not automatically bypass any requests for human confirmation. » | [Gemini API](https://aistudio.google.com/docs/terms) | V : le texte ne précise pas s'il vise les confirmations propres à l'outil. Décision 5. |
| G5 | Benchmark | rien trouvé | [Gemini API](https://aistudio.google.com/docs/terms), [APIs ToS](https://developers.google.com/terms), [Google ToS](https://policies.google.com/terms), [Antigravity](https://antigravity.google/terms), [use-policy](https://policies.google.com/terms/generative-ai/use-policy) | C : même réserve que A5. |
| G6 | Propriété des sorties | « Google won't claim ownership over that content » ; « Google may generate the same or similar content for others » | [Gemini API](https://aistudio.google.com/docs/terms), [Google ToS](https://policies.google.com/terms) | C. |
| G7 | Concurrence, entraînement | « may not use the Services to develop models that compete » ; « using AI-generated content from our services to develop machine learning models » | [Gemini API](https://aistudio.google.com/docs/terms), [Google ToS](https://policies.google.com/terms) | C : aucun modèle développé. |
| G8 | Quotas (2.d) | « will not attempt to circumvent, such limitations » | [APIs ToS](https://developers.google.com/terms) | C avec doute : changer de modèle (ADR 0013) ne contourne pas un quota ; aucun texte ne couvre `customModel`. |
| G9 | Mode sans interface | permis : « using the Antigravity CLI in headless mode » ; interdit : « repurposing the Antigravity harness to act as a raw model proxy » | [Antigravity](https://antigravity.google/terms) | C : la passerelle est en amont de l'API, l'outil ne sert pas de proxy. |
| G10 | Clé AI Studio dans Antigravity | rien trouvé : ni « AI Studio » ni « API key » | [Antigravity](https://antigravity.google/terms) | V : aucun texte ne dit quelles conditions régissent cette combinaison. |
| G11 | Interactions lues par Google | « Google employees and contractors may access, view, review and use Interactions » | [Antigravity](https://antigravity.google/terms) | C : copie expurgée ; sans effet sur la publication. |
| G12 | Aval de Google (6.c) | « suggests partnership with, sponsorship by, or endorsement by Google » | [APIs ToS](https://developers.google.com/terms) | C sans logo. Décision 8. |
| G13 | Provenance du contenu | aujourd'hui : « claiming it was created solely by a human, in order to deceive » ; au 05/01/2027 : « Misrepresenting the provenance of generated content. » | [use-policy](https://policies.google.com/terms/generative-ai/use-policy), [update](https://policies.google.com/terms/generative-ai/use-policy/update) | C : la règle s'élargit, « in order to deceive » disparaît de cette ligne. Décision 9. |

Dates affichées : Consumer Terms, 08/10/2025 ; Usage Policy d'Anthropic,
08/12/2026 ; Gemini API Additional Terms, 23/03/2026 ; Google APIs ToS,
09/11/2021 ; Google ToS, 30/07/2026 ; Prohibited Use Policy, 17/12/2024,
remplacée le 05/01/2027. Les autres pages n'affichent pas de date.

### Relevé en plus à la relecture du 12/12

La note ne cite pas ces deux passages. Ils touchent la passerelle du banc, qui
garde le jeton `setup-token` et relaie les requêtes de Claude Code (#256) :

- [aup](https://www.anthropic.com/legal/aup), en vigueur le
  08/12/2026, avant le premier run compté de Claude Code : interdit de « Resell, proxy, or otherwise provide access to Claude through
  unauthorized means, including services that route requests through consumer
  subscriptions ».
- [legal-and-compliance](https://code.claude.com/docs/en/legal-and-compliance) : « developers may not collect, store, or intermediate Claude.ai
  credentials or session tokens » ; la phrase d'avant vise les développeurs
  tiers qui relaient des requêtes « on behalf of their users ».

Lecture du projet : V. La passerelle ne donne accès à Claude à personne
d'autre, elle relaie les requêtes de Karim avec son propre jeton. Mais aucun
des deux textes ne dit si cet usage en est exclu. Décision 10.

### Relevé en plus à la relecture du 13/12 : noms et marques d'Anthropic

Le tableau ne cite pas cette clause. Elle n'est pas nouvelle : une copie
archivée de la page la contient déjà le 08/12/2026.

- [legal-and-compliance](https://code.claude.com/docs/en/legal-and-compliance),
  dans le passage sur les produits qui embarquent Claude Code : « Any other use
  of Anthropic's names or logos is governed by our Trademark Guidelines and
  requires our written permission. »
- [trademark-guidelines](https://www.anthropic.com/legal/trademark-guidelines),
  en vigueur le 01/08/2024 : « Our trademarks include our names, logos, brand
  elements » ; « You may only use our trademarks as specifically permitted by us
  and only in materials we approve beforehand. »

Lecture du projet : V. La page publique et le guide nomment des outils et des
fournisseurs pour dire ce qui a été mesuré, sans logo et sans laisser croire à
un lien. Aucun des deux textes ne dit si cet usage demande une permission.
Décision 11.

## Décisions

1. **Projet personnel et non commercial, sans offre payante** : le projet ne
   vend rien. L'abonnement Pro est l'accès aux modèles, pas une offre. Les
   conditions de l'API Gemini visent pourtant un usage professionnel : les
   deux qualifications sont tenues ensemble, et la page l'écrit comme une
   limite.
2. **`claude setup-token` est gardé, sur une inférence documentée** (ADR 0012,
   `docs/etat-de-l-art.md`) : la documentation le prévoit pour la CI et les
   scripts, ce que le projet lit comme la permission explicite demandée. Aucune
   source ne dit si une campagne de plusieurs runs est un usage ordinaire.
3. **La phrase sur les données de Google suit la clause de l'EEE.** Le projet
   est mené depuis la France. L'ADR 0012 porte la correction.
4. **Chacun ses comptes et ses clés**, sous les conditions qu'il a acceptées.
   La page et le guide le disent.
5. **Les confirmations humaines supprimées sont écrites en limite** :
   `--dangerously-skip-permissions` et `--permission-mode bypassPermissions`,
   dans un conteneur isolé. Le texte ne précise pas s'il vise ces outils.
6. **Le risque de réputation est accepté, sans prévenir les fournisseurs.**
   Des résultats défavorables à un outil peuvent être publiés. La page ne
   recommande aucun outil et nomme le modèle et l'accès à côté des chiffres.
7. **La page et le guide disent qu'ils ont été écrits avec Claude**, comme
   `LICENSING.md`.
8. **Aucun logo** de fournisseur ni d'outil. Les noms servent seulement à
   désigner ce qui a été mesuré.
9. **Publication avant le 05/01/2027**, date de la nouvelle politique d'usage
   de Google. **Les textes sont relus le jour de la mise en ligne** ; un
   changement qui touche à la publication l'arrête (spec 06, « GitHub Pages »,
   condition 4).
10. **Le relais de l'abonnement est écrit en limite, sans demande à
    Anthropic** (décision de Karim du 12/12/2026). La page dit que la
    passerelle relaie Claude Code avec le jeton de l'abonnement Pro et
    qu'aucune source lue ne confirme que c'est permis. Aucune demande n'a été
    envoyée : c'est un choix assumé, le doute reste ouvert.
11. **Les noms Claude Code, Anthropic, Antigravity CLI et Google sont publiés,
    sans permission demandée** (décision de Karim du 13/12/2026). Ils désignent
    ce qui a été mesuré. La page publique et chaque page du guide disent que le
    projet est personnel et indépendant, sans lien, soutien ni parrainage
    d'Anthropic ni de Google, et sans logo. Le doute sur les marques reste
    ouvert.

## Conséquences

- #243 relit chaque page du tableau le jour de la mise en ligne, et cite la
  date de lecture dans sa PR.
- Si la mise en ligne n'a pas eu lieu avant le 05/01/2027, cette décision est à
  reprendre avec la nouvelle politique de Google.
- Si Anthropic signale un problème, la partie concernée est retirée ou
  corrigée, et une note datée le dit sur la page. Une mesure comptée
  versionnée ne se retire pas pour autant (`CLAUDE.md`) : si la demande la
  vise, Karim décide.
- Dépublier ne retire ni les copies déjà faites ni l'historique public du
  dépôt (spec 06).

## Limites

- Les lectures du tableau sont celles du projet. Aucun fournisseur n'a été
  interrogé.
- Non lus : les Commercial Terms d'Anthropic et la page Brand Permissions de
  Google. La France est dans la
  [liste des régions de l'API Gemini](https://aistudio.google.com/docs/available-regions),
  lue le 11/12/2026.
