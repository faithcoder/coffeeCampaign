// The unique sequence is a printable receipt reference. Width grows after ZZZZ.
export function posCode(sequence: number) {
  return `HC-${sequence.toString(36).toUpperCase().padStart(4, '0')}`;
}
export const posCodeSql =
  "CONCAT('HC-',LPAD(CONV(v.pos_number,10,36),GREATEST(4,LENGTH(CONV(v.pos_number,10,36))),'0'))";
