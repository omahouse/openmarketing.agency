/** Asks the Docker daemon which log driver containers get by default. */
export const logDriverQuery = ['info', '--format', '{{.LoggingDriver}}'];

/**
 * The Compose `logging` setting for a container OMA runs. Docker's usual driver, json-file, keeps every line for
 * the container's life, and Traefik logs each request, so a busy or scanned install would fill its disk.
 * Any other driver (journald, local, a log service) is the operator's choice and manages its own size.
 */
export const logLimit = (driver?: string) => driver?.trim() === 'json-file'
  ? { logging: { driver: 'json-file', options: { 'max-size': '10m', 'max-file': '3' } } } : {};
