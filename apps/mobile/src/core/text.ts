/** "1 canción", "3 canciones": el número con la palabra en singular o plural. */
export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
