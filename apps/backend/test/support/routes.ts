import type { INestApplication } from '@nestjs/common';
import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { DiscoveryService, MetadataScanner } from '@nestjs/core';
import { NO_STORE_REQUIRED } from '../../src/common/auth/no-store-required.decorator';

/**
 * Where `@Public()` of @nestjs/authentication writes `{ public: true }`
 * (its `AUTHENTICATION_METADATA`, not exported from the package).
 */
const AUTHENTICATION_ROUTE = 'authentication:route';

/** The global prefix configure-app.ts sets. */
const PREFIX = 'api';

export interface ServedRoute {
  /** `METHOD /api/path`, the key the isolation lists use. */
  key: string;
  method: string;
  path: string;
  /** `@Public()`: no session needed. */
  isPublic: boolean;
  /** `@NoStoreRequired()` (or `@PublicRoute()`): ActiveMemberGuard does not look for a membership. */
  noStoreRequired: boolean;
}

const join = (...parts: string[]) =>
  `/${parts
    .flatMap((part) => part.split('/'))
    .filter(Boolean)
    .join('/')}`;

/**
 * Every HTTP route the running app serves, read from Nest's own metadata
 * (specs/012-release-candidate research.md R9), so a route cannot be missed
 * by being absent from a hand-written list.
 */
export function listRoutes(app: INestApplication): ServedRoute[] {
  const discovery = app.get(DiscoveryService);
  const scanner = app.get(MetadataScanner);
  const routes: ServedRoute[] = [];

  for (const wrapper of discovery.getControllers()) {
    const { instance, metatype } = wrapper;
    if (!instance || !metatype) continue;
    const controllerPaths = [Reflect.getMetadata(PATH_METADATA, metatype) ?? ''].flat() as string[];
    const prototype = Object.getPrototypeOf(instance) as object;

    for (const name of scanner.getAllMethodNames(prototype)) {
      const handler = (prototype as Record<string, unknown>)[name] as object;
      const methodPath = Reflect.getMetadata(PATH_METADATA, handler) as string | string[] | undefined;
      if (methodPath === undefined) continue;
      const requestMethod = Reflect.getMetadata(METHOD_METADATA, handler) as RequestMethod;
      const method = RequestMethod[requestMethod];

      const auth = {
        ...(Reflect.getMetadata(AUTHENTICATION_ROUTE, metatype) as { public?: boolean } | undefined),
        ...(Reflect.getMetadata(AUTHENTICATION_ROUTE, handler) as { public?: boolean } | undefined),
      };
      const noStoreRequired =
        (Reflect.getMetadata(NO_STORE_REQUIRED, handler) as boolean | undefined) ??
        (Reflect.getMetadata(NO_STORE_REQUIRED, metatype) as boolean | undefined) ??
        false;

      for (const controllerPath of controllerPaths) {
        for (const path of [methodPath].flat()) {
          const full = join(PREFIX, controllerPath, path);
          routes.push({
            key: `${method} ${full}`,
            method,
            path: full,
            isPublic: auth.public === true,
            noStoreRequired,
          });
        }
      }
    }
  }
  return routes.sort((a, b) => a.key.localeCompare(b.key));
}
