/**
 * Écran 2 : fiche dossier.
 * Remplace : WEB-INF/jsp/fiche.jsp, ShowDossierAction (/fiche, /ficheSaisie),
 * SaveDossierAction (/enregistrer), DossierForm, validation.xml (form
 * dossierForm), DossierView, Status (verrous). Fiche de comportement : PARITE.md.
 */
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { DossierVue } from '../../../shared/contrat.js';
import { formaterDate } from '../../../shared/dates.js';
import { message } from '../../../shared/messages.js';
import { libelleStatut } from '../../../shared/statuts.js';
import type { ChampFiche, ErreurValidation, ValeursFiche } from '../../../shared/validation.js';
import { ErreurHttp, type ServeurDossiers } from '../../api/serveur.js';
import { Cadre, Ligne, ListeErreurs, useTitre } from '../../composants/Cadre.js';
import { PageErreurHttp } from '../../composants/PageErreurHttp.js';
import { Lien, naviguer } from '../../routeur.js';

type Chargement =
  | { type: 'chargement' }
  | { type: 'pret'; dossier: DossierVue }
  | { type: 'echec'; status: number; detail?: string | undefined };

function echecDepuis(e: unknown): { type: 'echec'; status: number; detail?: string | undefined } {
  return e instanceof ErreurHttp ? { type: 'echec', status: e.status, detail: e.detail } : { type: 'echec', status: 500 };
}

export function Fiche({ api, numero }: { api: ServeurDossiers; numero: string }) {
  useTitre('Fiche dossier');
  const [etat, setEtat] = useState<Chargement>({ type: 'chargement' });

  useEffect(() => {
    const controle = new AbortController();
    api
      .lireDossier(numero, controle.signal)
      .then(({ dossier }) => setEtat({ type: 'pret', dossier }))
      .catch((e: unknown) => {
        if (!controle.signal.aborted) setEtat(echecDepuis(e));
      });
    return () => controle.abort();
  }, [api, numero]);

  if (etat.type === 'echec') return <PageErreurHttp status={etat.status} message={etat.detail} />;
  if (etat.type === 'chargement') return <Cadre titre="Fiche dossier" occupe />;
  return <FicheChargee api={api} dossierInitial={etat.dossier} surEchec={(e) => setEtat(echecDepuis(e))} />;
}

/** Ctrl+S de la JSP : keyCode 83 avec Ctrl (pas Cmd), quels que soient les autres modificateurs. */
function estCtrlS(e: KeyboardEvent): boolean {
  return e.ctrlKey && (e.keyCode === 83 || (e.keyCode === 0 && e.key.toLowerCase() === 's'));
}

function FicheChargee({
  api,
  dossierInitial,
  surEchec,
}: {
  api: ServeurDossiers;
  dossierInitial: DossierVue;
  surEchec: (e: unknown) => void;
}) {
  // Après un refus, la fiche garde la saisie et ne relit que le statut (/ficheSaisie.do).
  const [dossier, setDossier] = useState(dossierInitial);
  const [valeurs, setValeurs] = useState<ValeursFiche>({ applicant: dossierInitial.applicant, subject: dossierInitial.subject });
  const [erreurs, setErreurs] = useState<ErreurValidation<ChampFiche>[]>([]);
  const [envoiEnCours, setEnvoiEnCours] = useState(false);
  const champObjet = useRef<HTMLInputElement>(null);
  const enCours = useRef(false);

  // html:form focus="subject" : le focus est sur « Objet » à chaque affichage de la fiche.
  useEffect(() => {
    champObjet.current?.focus();
  }, [erreurs]);

  const enregistrerRef = useRef<() => void>(() => undefined);
  enregistrerRef.current = () => {
    if (enCours.current) return;
    enCours.current = true;
    setEnvoiEnCours(true);
    api
      .enregistrer(dossier.number, valeurs)
      .then((resultat) => {
        if (resultat.type === 'enregistre') {
          // Redirection vers /fiche.do : la fiche est relue, sans message.
          naviguer(`/fiche.do?number=${encodeURIComponent(dossier.number)}`);
          return;
        }
        setErreurs(resultat.erreurs);
        setDossier(resultat.dossier);
      })
      .catch(surEchec)
      .finally(() => {
        enCours.current = false;
        setEnvoiEnCours(false);
      });
  };

  // Script de la JSP : Ctrl+S est toujours intercepté (pas de boîte « Enregistrer sous ») ;
  // il n'enregistre que si la fiche est modifiable.
  const modifiable = dossier.modifiable;
  useEffect(() => {
    const surTouche = (e: KeyboardEvent) => {
      if (!estCtrlS(e)) return;
      e.preventDefault();
      if (modifiable) enregistrerRef.current();
    };
    document.addEventListener('keydown', surTouche);
    return () => document.removeEventListener('keydown', surTouche);
  }, [modifiable]);

  const envoyer = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    enregistrerRef.current();
  };

  return (
    <Cadre titre="Fiche dossier">
      <Ligne>
        <ListeErreurs messages={erreurs.map((e) => message(e.cle))} />
        <form name="dossierForm" method="post" action="/enregistrer.do" onSubmit={envoyer}>
          <table border={0} cellPadding={2} cellSpacing={0}>
            <tbody>
              <tr>
                <td>Numéro</td>
                <td>{dossier.number}</td>
              </tr>
              <tr>
                <td>Statut</td>
                <td>{libelleStatut(dossier.status)}</td>
              </tr>
              <tr>
                <td>Déposé le</td>
                <td>{formaterDate(dossier.filedOn)}</td>
              </tr>
              <tr>
                <td>
                  <label htmlFor="applicant">Demandeur</label>
                </td>
                <td>
                  <input
                    type="text"
                    name="applicant"
                    id="applicant"
                    size={50}
                    tabIndex={2}
                    readOnly={dossier.demandeurVerrouille}
                    value={valeurs.applicant}
                    onChange={(e) => setValeurs((v) => ({ ...v, applicant: e.target.value }))}
                  />
                </td>
              </tr>
              <tr>
                <td>
                  <label htmlFor="subject">Objet</label>
                </td>
                <td>
                  <input
                    type="text"
                    name="subject"
                    id="subject"
                    size={80}
                    tabIndex={1}
                    ref={champObjet}
                    readOnly={dossier.objetVerrouille}
                    value={valeurs.subject}
                    onChange={(e) => setValeurs((v) => ({ ...v, subject: e.target.value }))}
                  />
                </td>
              </tr>
              {modifiable ? (
                <tr>
                  <td>&nbsp;</td>
                  <td>
                    <input type="submit" value="Enregistrer" tabIndex={3} disabled={envoiEnCours} />
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </form>
        {dossier.remiseLiee ? (
          <p>
            <Lien href={`/remise.do?number=${encodeURIComponent(dossier.number)}`}>Remise</Lien>
          </p>
        ) : null}
      </Ligne>
    </Cadre>
  );
}
