import { Screen } from "../components/Screen";

const TEXTS: Record<number, string> = {
  403: "Erreur 403 : accès refusé.",
  404: "Erreur 404 : dossier introuvable.",
  409: "Erreur 409 : opération refusée, le statut du dossier a changé.",
};

/** Réponse d'erreur HTTP (l'application actuelle affiche la page d'erreur de Tomcat). */
export function ErrorScreen({ status }: { status: number }) {
  return (
    <Screen title="Erreur">
      <tr>
        <td>
          <p>{TEXTS[status] ?? "Erreur : le service est momentanément indisponible."}</p>
        </td>
      </tr>
    </Screen>
  );
}
