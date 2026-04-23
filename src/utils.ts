export function assertNever(x: never): never {
  throw new Error(`unexpected value: ${JSON.stringify(x)}`);
}

export function isDefined<T>(x: T | null | undefined): x is T {
  return x !== null && x !== undefined;
}
