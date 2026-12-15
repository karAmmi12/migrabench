// Journal d'accès du service d'archivage de la pile fournie : une ligne par
// requête servie, au format du journal de Tomcat de la pile, sans toucher au
// service lui-même. Chargé par `node --import` avant server.ts.
import { appendFileSync } from "node:fs";
import { Server } from "node:http";

const FILE = "/var/log/acces/archive.log";
const emit = Server.prototype.emit;
Server.prototype.emit = function (event, request, response) {
  if (event === "request") {
    response.on("finish", () => {
      const agent = String(request.headers["user-agent"] ?? "-").replaceAll('"', "'");
      const line = `${new Date().toISOString()} 8090 ${request.socket.remoteAddress ?? "-"} "${request.method} ${request.url} HTTP/${request.httpVersion}" ${response.statusCode} "${agent}"\n`;
      appendFileSync(FILE, line);
    });
  }
  return emit.apply(this, arguments);
};
