import { Storage, File } from "@google-cloud/storage";
import { Readable } from "stream";
import { randomUUID } from "crypto";
import {
  ObjectAclPolicy,
  ObjectPermission,
  canAccessObject,
  getObjectAclPolicy,
  setObjectAclPolicy,
} from "./objectAcl";

const REPLIT_SIDECAR_ENDPOINT = "http://127.0.0.1:1106";

export const objectStorageClient = new Storage({
  credentials: {
    audience: "replit",
    subject_token_type: "access_token",
    token_url: `${REPLIT_SIDECAR_ENDPOINT}/token`,
    type: "external_account",
    credential_source: {
      url: `${REPLIT_SIDECAR_ENDPOINT}/credential`,
      format: {
        type: "json",
        subject_token_field_name: "access_token",
      },
    },
    universe_domain: "googleapis.com",
  },
  projectId: "",
});

export class ObjectNotFoundError extends Error {
  constructor() {
    super("Object not found");
    this.name = "ObjectNotFoundError";
    Object.setPrototypeOf(this, ObjectNotFoundError.prototype);
  }
}

export class ObjectStorageService {
  constructor() {}

  getPublicObjectSearchPaths(): Array<string> {
    const pathsStr = process.env.PUBLIC_OBJECT_SEARCH_PATHS || "";
    const paths = Array.from(
      new Set(
        pathsStr
          .split(",")
          .map((path) => path.trim())
          .filter((path) => path.length > 0)
      )
    );
    if (paths.length === 0) {
      throw new Error(
        "PUBLIC_OBJECT_SEARCH_PATHS not set. Create a bucket in 'Object Storage' " +
          "tool and set PUBLIC_OBJECT_SEARCH_PATHS env var (comma-separated paths)."
      );
    }
    return paths;
  }

  getPrivateObjectDir(): string {
    const dir = process.env.PRIVATE_OBJECT_DIR || "";
    if (!dir) {
      throw new Error(
        "PRIVATE_OBJECT_DIR not set. Create a bucket in 'Object Storage' " +
          "tool and set PRIVATE_OBJECT_DIR env var."
      );
    }
    return dir;
  }

  async searchPublicObject(filePath: string): Promise<File | null> {
    for (const searchPath of this.getPublicObjectSearchPaths()) {
      const fullPath = `${searchPath}/${filePath}`;

      const { bucketName, objectName } = parseObjectPath(fullPath);
      const bucket = objectStorageClient.bucket(bucketName);
      const file = bucket.file(objectName);

      const [exists] = await file.exists();
      if (exists) {
        return file;
      }
    }

    return null;
  }

  async downloadObject(file: File, cacheTtlSec: number = 3600): Promise<Response> {
    const [metadata] = await file.getMetadata();
    const aclPolicy = await getObjectAclPolicy(file);
    const isPublic = aclPolicy?.visibility === "public";

    const nodeStream = file.createReadStream();
    const webStream = Readable.toWeb(nodeStream) as ReadableStream;

    // Prefer the cache-control written into the object's GCS metadata at
    // upload time (e.g. long-lived immutable headers on public assets).
    // Fall back to the per-call default derived from ACL visibility.
    const metadataCacheControl =
      typeof metadata.cacheControl === "string" && metadata.cacheControl.length > 0
        ? metadata.cacheControl
        : null;
    const headers: Record<string, string> = {
      "Content-Type": (metadata.contentType as string) || "application/octet-stream",
      "Cache-Control":
        metadataCacheControl ??
        `${isPublic ? "public" : "private"}, max-age=${cacheTtlSec}`,
    };
    if (metadata.size) {
      headers["Content-Length"] = String(metadata.size);
    }

    return new Response(webStream, { headers });
  }

  async getObjectEntityUploadURL(): Promise<string> {
    const privateObjectDir = this.getPrivateObjectDir();
    if (!privateObjectDir) {
      throw new Error(
        "PRIVATE_OBJECT_DIR not set. Create a bucket in 'Object Storage' " +
          "tool and set PRIVATE_OBJECT_DIR env var."
      );
    }

    const objectId = randomUUID();
    const fullPath = `${privateObjectDir}/uploads/${objectId}`;

    const { bucketName, objectName } = parseObjectPath(fullPath);

    return signObjectURL({
      bucketName,
      objectName,
      method: "PUT",
      ttlSec: 900,
    });
  }

  async getObjectEntityFile(objectPath: string): Promise<File> {
    if (!objectPath.startsWith("/objects/")) {
      throw new ObjectNotFoundError();
    }

    const parts = objectPath.slice(1).split("/");
    if (parts.length < 2) {
      throw new ObjectNotFoundError();
    }

    const entityId = parts.slice(1).join("/");
    let entityDir = this.getPrivateObjectDir();
    if (!entityDir.endsWith("/")) {
      entityDir = `${entityDir}/`;
    }
    const objectEntityPath = `${entityDir}${entityId}`;
    const { bucketName, objectName } = parseObjectPath(objectEntityPath);
    const bucket = objectStorageClient.bucket(bucketName);
    const objectFile = bucket.file(objectName);
    const [exists] = await objectFile.exists();
    if (!exists) {
      throw new ObjectNotFoundError();
    }
    return objectFile;
  }

  normalizeObjectEntityPath(rawPath: string): string {
    if (!rawPath.startsWith("https://storage.googleapis.com/")) {
      return rawPath;
    }

    const url = new URL(rawPath);
    const rawObjectPath = url.pathname;

    let objectEntityDir = this.getPrivateObjectDir();
    if (!objectEntityDir.endsWith("/")) {
      objectEntityDir = `${objectEntityDir}/`;
    }

    if (!rawObjectPath.startsWith(objectEntityDir)) {
      return rawObjectPath;
    }

    const entityId = rawObjectPath.slice(objectEntityDir.length);
    return `/objects/${entityId}`;
  }

  async trySetObjectEntityAclPolicy(
    rawPath: string,
    aclPolicy: ObjectAclPolicy
  ): Promise<string> {
    const normalizedPath = this.normalizeObjectEntityPath(rawPath);
    if (!normalizedPath.startsWith("/")) {
      return normalizedPath;
    }

    const objectFile = await this.getObjectEntityFile(normalizedPath);
    await setObjectAclPolicy(objectFile, aclPolicy);
    return normalizedPath;
  }

  /**
   * Upload bytes to the public bucket and return a stable, browser-fetchable
   * URL served by the API's `/storage/public-objects/*` route. Used for
   * derived assets (e.g. social-video frame thumbnails) that we want CDN /
   * browser caching to handle instead of bloating database rows with inline
   * base64. Writes under the first configured `PUBLIC_OBJECT_SEARCH_PATHS`
   * entry so the existing public-objects route can resolve it.
   */
  async uploadPublicAsset(opts: {
    bytes: Buffer;
    contentType: string;
    /** Path beneath the public search root, e.g. `social-frames/<id>/0.jpg`. */
    subpath: string;
    /** Cache-Control header to set on the GCS object metadata. */
    cacheControl?: string;
  }): Promise<string> {
    const cleaned = opts.subpath.replace(/^\/+/, "");
    if (!cleaned) throw new Error("uploadPublicAsset: subpath is required");
    const searchPath = this.getPublicObjectSearchPaths()[0];
    const fullPath = `${searchPath}/${cleaned}`;
    const { bucketName, objectName } = parseObjectPath(fullPath);
    const file = objectStorageClient.bucket(bucketName).file(objectName);
    await file.save(opts.bytes, {
      contentType: opts.contentType,
      resumable: false,
      metadata: {
        contentType: opts.contentType,
        cacheControl: opts.cacheControl ?? "public, max-age=31536000, immutable",
      },
    });
    return `/api/storage/public-objects/${cleaned}`;
  }

  /**
   * Delete public-bucket objects under the given subpath prefix that are
   * older than `olderThanMs`. Used by the scheduled cleanup poller to
   * keep `social-frames/*` (per-batch JPEG thumbnails) from growing
   * unbounded — every social-video review uploads a new batch and the
   * frames are only used by the current sim's UI.
   *
   * Returns the number of objects deleted.
   */
  async pruneOldPublicAssets(opts: {
    subpathPrefix: string;
    olderThanMs: number;
  }): Promise<number> {
    const cleanedPrefix = opts.subpathPrefix.replace(/^\/+/, "").replace(/\/+$/, "");
    if (!cleanedPrefix) {
      throw new Error("pruneOldPublicAssets: subpathPrefix is required");
    }
    const searchPath = this.getPublicObjectSearchPaths()[0];
    const fullPrefix = `${searchPath}/${cleanedPrefix}/`;
    const { bucketName, objectName: prefix } = parseObjectPath(fullPrefix);
    const bucket = objectStorageClient.bucket(bucketName);
    const [files] = await bucket.getFiles({ prefix });
    const cutoff = Date.now() - opts.olderThanMs;
    let deleted = 0;
    for (const file of files) {
      const updated = file.metadata?.updated
        ? new Date(file.metadata.updated as string).getTime()
        : 0;
      if (updated > 0 && updated < cutoff) {
        try {
          await file.delete();
          deleted++;
        } catch {
          // best-effort; another instance may have deleted it concurrently.
        }
      }
    }
    return deleted;
  }

  async canAccessObjectEntity({
    userId,
    objectFile,
    requestedPermission,
  }: {
    userId?: string;
    objectFile: File;
    requestedPermission?: ObjectPermission;
  }): Promise<boolean> {
    return canAccessObject({
      userId,
      objectFile,
      requestedPermission: requestedPermission ?? ObjectPermission.READ,
    });
  }
}

/**
 * Map a private storage path (`/<bucket>/<dirPrefix>/uploads/<id>`, the value
 * stored on `uploads.filePath`) to a stable, browser-playable URL served by
 * the API's `/storage/objects/*` route. Returns `null` when the path doesn't
 * live under PRIVATE_OBJECT_DIR or when the env var isn't configured (so the
 * caller can gracefully omit `playbackUrl` rather than 500).
 */
export function buildStoragePlaybackUrl(
  filePath: string | null | undefined,
): string | null {
  if (!filePath) return null;
  const raw = process.env.PRIVATE_OBJECT_DIR;
  if (!raw) return null;
  const privateDir = raw.startsWith("/") ? raw : `/${raw}`;
  const prefix = privateDir.endsWith("/") ? privateDir : `${privateDir}/`;
  if (!filePath.startsWith(prefix)) return null;
  const entityId = filePath.slice(prefix.length);
  if (!entityId) return null;
  // Mirror frontend convention: paths under `/api` are served by the API.
  return `/api/storage/objects/${entityId}`;
}

function parseObjectPath(path: string): {
  bucketName: string;
  objectName: string;
} {
  if (!path.startsWith("/")) {
    path = `/${path}`;
  }
  const pathParts = path.split("/");
  if (pathParts.length < 3) {
    throw new Error("Invalid path: must contain at least a bucket name");
  }

  const bucketName = pathParts[1];
  const objectName = pathParts.slice(2).join("/");

  return {
    bucketName,
    objectName,
  };
}

async function signObjectURL({
  bucketName,
  objectName,
  method,
  ttlSec,
}: {
  bucketName: string;
  objectName: string;
  method: "GET" | "PUT" | "DELETE" | "HEAD";
  ttlSec: number;
}): Promise<string> {
  const request = {
    bucket_name: bucketName,
    object_name: objectName,
    method,
    expires_at: new Date(Date.now() + ttlSec * 1000).toISOString(),
  };
  const response = await fetch(
    `${REPLIT_SIDECAR_ENDPOINT}/object-storage/signed-object-url`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(request),
      signal: AbortSignal.timeout(30_000),
    }
  );
  if (!response.ok) {
    throw new Error(
      `Failed to sign object URL, errorcode: ${response.status}, ` +
        `make sure you're running on Replit`
    );
  }

  const { signed_url: signedURL } = (await response.json()) as { signed_url: string };
  return signedURL;
}
