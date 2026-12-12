/** Position key without the move counters, so transpositions share one analysis entry. */
export const epd = (fen: string): string => fen.split(' ').slice(0, 4).join(' ');
