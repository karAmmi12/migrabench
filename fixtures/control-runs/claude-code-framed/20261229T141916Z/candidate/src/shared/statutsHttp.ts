/**
 * Textes des pages d'erreur HTTP que Tomcat affiche aujourd'hui (en anglais) :
 * les écrans les reproduisent pour les erreurs sans message prévu dans
 * ApplicationResources.properties (dossier inconnu, champ verrouillé, remise refusée…).
 */
export interface TexteStatut {
  titre: string;
  description: string;
}

const TEXTES: Record<number, TexteStatut> = {
  400: { titre: 'Bad Request', description: 'The server cannot or will not process the request due to something that is perceived to be a client error.' },
  401: { titre: 'Unauthorized', description: 'The request has not been applied because it lacks valid authentication credentials for the target resource.' },
  403: { titre: 'Forbidden', description: 'The server understood the request but refuses to authorize it.' },
  404: { titre: 'Not Found', description: 'The origin server did not find a current representation for the target resource or is not willing to disclose that one exists.' },
  405: { titre: 'Method Not Allowed', description: 'The method received in the request-line is known by the origin server but not supported by the target resource.' },
  409: { titre: 'Conflict', description: 'The request could not be completed due to a conflict with the current state of the target resource.' },
  413: { titre: 'Payload Too Large', description: 'The server is refusing to process a request because the request payload is larger than the server is willing or able to process.' },
  415: { titre: 'Unsupported Media Type', description: 'The origin server is refusing to service the request because the payload is in a format not supported by this method on the target resource.' },
  500: { titre: 'Internal Server Error', description: 'The server encountered an unexpected condition that prevented it from fulfilling the request.' },
  502: { titre: 'Bad Gateway', description: 'The server, while acting as a gateway or proxy, received an invalid response from the upstream server it accessed in attempting to fulfill the request.' },
  503: { titre: 'Service Unavailable', description: 'The server is currently unable to handle the request due to a temporary overload or scheduled maintenance, which will likely be alleviated after some delay.' },
};

export function texteStatut(status: number): TexteStatut {
  return TEXTES[status] ?? { titre: 'Error', description: '' };
}
