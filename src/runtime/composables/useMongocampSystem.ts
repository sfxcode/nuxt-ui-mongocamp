import { useMongocampClientApi } from '#imports'
import type { Capabilities, ClusterMemberInformation, DatabaseInfo, SystemStats } from '@sfxcode/nuxt-mongocamp-server'
import { buildConfigRows } from '../utils/configRows'
import type { ConfigRow } from '../utils/configRows'

import { healthAnswerOf } from '../utils/serverStatus'
import type { ServerHealthAnswer } from '../utils/serverStatus'

const REQUEST_TIMEOUT_MS = 15000

// The generated API client has no built-in request timeout, so a hung server
// response leaves callers' promises pending forever (neither resolved nor
// rejected). Passing an AbortSignal via initOverrides bounds every call here
// so a dead endpoint surfaces as a rejected promise instead of an infinite hang.
function withTimeout(): RequestInit {
  return { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) }
}

export interface ServerCluster {
  coordinator: ClusterMemberInformation
  members: ClusterMemberInformation[]
}

export interface ServerInfo {
  /** Version of the MongoDB server the MongoCamp server is connected to, e.g. `9.0.4`. */
  mongoDbVersion: string
  /** The same version as numbers (`[9, 0, 4, 0]`), empty if the server sent none. */
  mongoDbVersionArray: number[]
}

/**
 * Read-only wrapper for databaseApi, applicationApi and the cluster view of systemApi. Deliberately read-only —
 * deleteDatabase, shutdown and updateConfiguration are out of scope (cross-cutting, highly
 * destructive) and not exposed. The server's settings and configuration payloads contain real secrets
 * (auth secret, database credentials and host), so the settings methods never hand them out: the
 * configuration methods return rows that are already masked (see utils/configRows.ts). `GET /system/settings`
 * is not used at all — since server 2.2 it holds nothing but that configuration map, secrets included.
 */
export function useMongocampSystem() {
  const { databaseApi, applicationApi, systemApi } = useMongocampClientApi()

  async function listDatabases(): Promise<string[]> {
    return databaseApi.listDatabases(withTimeout())
  }

  async function getDatabaseInfos(): Promise<DatabaseInfo[]> {
    return databaseApi.databaseInfos(withTimeout())
  }

  async function getDatabaseInfo(databaseName: string): Promise<DatabaseInfo> {
    return databaseApi.getDatabaseInfo({ databaseName }, withTimeout())
  }

  async function listCollectionsByDatabase(databaseName: string): Promise<string[]> {
    return databaseApi.listCollectionsByDatabase({ databaseName }, withTimeout())
  }

  async function listConfigurations(): Promise<ConfigRow[]> {
    return buildConfigRows(await applicationApi.listConfigurations(withTimeout()))
  }

  async function getConfig(configurationKey: string): Promise<ConfigRow> {
    const [row] = buildConfigRows([await applicationApi.getConfig({ configurationKey }, withTimeout())])
    if (!row) throw new Error(`The server returned no usable configuration for "${configurationKey}"`)
    return row
  }

  // `members` is optional in the API type; a node that lists none is still its own (only) member.
  async function getCluster(): Promise<ServerCluster> {
    const cluster = await systemApi.viewCluster(withTimeout())
    return { coordinator: cluster.coordinator, members: cluster.members?.length ? cluster.members : [cluster.coordinator] }
  }

  // `GET /system/info` (administrators only — a non-admin gets 401, code 4011): the version of the MongoDB server behind
  // MongoCamp. Every user can read the major version from `getCapabilities().mongoDbMajor`.
  async function getServerInfo(): Promise<ServerInfo> {
    const info = await systemApi.systemInfo(withTimeout())
    return { mongoDbVersion: info.mongoDbVersion, mongoDbVersionArray: info.mongoDbVersionArray ?? [] }
  }

  // `GET /system/stats` (administrators only): uptime, connections, operation counters (totals since the database server started)
  // and the replica set. `partial: true` = the database user lacks the clusterMonitor role, so those parts are absent.
  async function getStats(): Promise<SystemStats> {
    return systemApi.systemStats(withTimeout())
  }

  // `GET /system/capabilities` (every logged-in user): server version, feature names, MongoDB major version, limits (incl.
  // the status a missing grant is answered with) and the aggregation operators the server refuses.
  async function getCapabilities(): Promise<Capabilities> {
    return systemApi.systemCapabilities(withTimeout())
  }

  /**
   * Server 2.11 health, no login needed: `live` (the process answers; 503 while it shuts down) or `ready` (MongoDB answers a
   * ping, the migrations are applied, not shutting down; 503 names the failing checks, administrators also get messages).
   * A 503 is an answer, returned like a 200; only no answer at all (network, timeout) rejects.
   */
  async function getHealth(kind: 'live' | 'ready' = 'ready'): Promise<ServerHealthAnswer> {
    try {
      const response = kind === 'live' ? await systemApi.healthLiveRaw(withTimeout()) : await systemApi.healthReadyRaw(withTimeout())
      return healthAnswerOf(await response.raw.json(), response.raw.status)
    }
    catch (error) {
      const response = (error as { response?: Response } | null)?.response
      if (response?.status === 503) return healthAnswerOf(await response.clone().json().catch(() => null), 503)
      throw error
    }
  }

  return { getCluster, getServerInfo, getStats, getCapabilities, getHealth, listDatabases, getDatabaseInfos, getDatabaseInfo, listCollectionsByDatabase, listConfigurations, getConfig }
}
