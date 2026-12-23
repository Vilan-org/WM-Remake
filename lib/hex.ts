// Octets en hex minuscule : clés aléatoires et empreintes (Idempotency-Key de secours, jeton de la porte, clé de « Changer d'adresse »).
export const hex = (bytes: ArrayBuffer | Uint8Array): string => Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('')
