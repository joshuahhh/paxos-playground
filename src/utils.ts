export function assertNever(x: never): never {
  throw new Error(`unexpected value: ${JSON.stringify(x)}`);
}

export function isDefined<T>(x: T | null | undefined): x is T {
  return x !== null && x !== undefined;
}

export function assert(
  condition: boolean,
  message?: string,
): asserts condition {
  if (!condition) {
    throw new Error(message);
  }
}

export function assertDefined<T>(x: T | null | undefined): T {
  assert(isDefined(x), `Expected defined value, got: ${JSON.stringify(x)}`);
  return x;
}
