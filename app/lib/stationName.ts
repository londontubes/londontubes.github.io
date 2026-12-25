/** "Balham Underground Station" -> "Balham". Safe to import in client code. */
export function cleanStationName(displayName: string): string {
  return displayName
    .replace(/\s+(Underground|Rail|DLR|Overground)\s+Station$/i, '')
    .replace(/\s+Tram Stop$/i, '')
    .replace(/\s+Station$/i, '')
    .replace(/\s+\(London\)$/i, '')
    .replace(/^King's Cross & St Pancras International$/, "King's Cross St Pancras")
    .trim()
}
