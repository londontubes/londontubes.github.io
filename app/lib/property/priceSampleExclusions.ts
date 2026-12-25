// Sampled before their Rightmove ids were corrected (they pointed at West
// Acton, Barrhead, Warren Street, Walthamstow Queens Road and the Underground
// station), so the stored figures describe the wrong place.
//
// King's Cross St Pancras (HUBKGX) is excluded on plausibility alone: its
// sample gives a £700 median rent and a single £235,000 sale in Zone 1, far
// below every neighbour. Its Rightmove id has not been checked.
export const PRICE_SAMPLE_EXCLUDED = new Set(['HUBWAT', 'HUBBAN', 'HUBVIC', '940GZZLUUXB', '910GBTHNLGR', 'HUBKGX'])

// A median of one or two listings says little about an area.
export const MIN_RENT_SAMPLE = 5
export const MIN_SALE_SAMPLE = 3
