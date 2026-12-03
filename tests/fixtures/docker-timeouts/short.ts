// Délais de docker raccourcis pour les mesures sous un faux `docker` muet
// (tests/runner/runner-errors.test.ts), chargé par `node --import`.
import { DOCKER_TIMEOUTS } from "../../../shared/docker-timeouts.ts";

Object.assign(DOCKER_TIMEOUTS, { command: 2_000, stackUp: 2_000, imageBuild: 2_000, logs: 2_000, killGrace: 200 });
