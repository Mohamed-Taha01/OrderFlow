export abstract class DatabaseHealth {
  abstract ping(): Promise<boolean>;
}

export abstract class CacheHealth {
  abstract ping(): Promise<boolean>;
}
