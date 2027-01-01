import fs from 'node:fs';
import path from 'node:path';
import { getAdminSupabaseClient } from '../../config/supabase.js';
import { logger } from '../../shared/logger/index.js';
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SAFE_OBJECT_NAME_REGEX = /^[A-Za-z0-9._-]+$/;
function normalizeRelativeSegments(rel) {
    const cleaned = String(rel || '').replace(/\\/g, '/').replace(/^\/+/, '').trim();
    if (!cleaned || cleaned.includes('..') || cleaned.includes('\0')) {
        return null;
    }
    return cleaned;
}
function countFilesRecursive(targetPath) {
    if (!fs.existsSync(targetPath))
        return 0;
    const stat = fs.statSync(targetPath);
    if (!stat.isDirectory())
        return 1;
    let total = 0;
    for (const entry of fs.readdirSync(targetPath, { withFileTypes: true })) {
        const child = path.join(targetPath, entry.name);
        if (entry.isDirectory()) {
            total += countFilesRecursive(child);
        }
        else {
            total += 1;
        }
    }
    return total;
}
function removeLocalDirectorySafely(rootDir, targetDir) {
    const resolvedRoot = path.resolve(rootDir);
    const resolvedTarget = path.resolve(targetDir);
    if (!resolvedTarget.startsWith(resolvedRoot + path.sep)) {
        return 0;
    }
    if (!fs.existsSync(resolvedTarget)) {
        return 0;
    }
    const fileCount = countFilesRecursive(resolvedTarget);
    fs.rmSync(resolvedTarget, { recursive: true, force: true });
    return fileCount;
}
function removeLocalFileSafely(rootDir, targetFile) {
    const resolvedRoot = path.resolve(rootDir);
    const resolvedTarget = path.resolve(targetFile);
    if (!resolvedTarget.startsWith(resolvedRoot + path.sep)) {
        return 0;
    }
    if (!fs.existsSync(resolvedTarget)) {
        return 0;
    }
    fs.rmSync(resolvedTarget, { force: true });
    return 1;
}
async function listSupabaseObjectsRecursive(supabase, bucket, prefix, warnings) {
    const objects = [];
    const queue = [prefix];
    const visited = new Set();
    while (queue.length > 0) {
        const current = queue.shift();
        if (visited.has(current))
            continue;
        visited.add(current);
        let offset = 0;
        const limit = 100;
        while (true) {
            const { data, error } = await supabase.storage
                .from(bucket)
                .list(current, { limit, offset, sortBy: { column: 'name', order: 'asc' } });
            if (error) {
                const msg = String(error.message || '');
                if (!/not found|does not exist|bucket/i.test(msg)) {
                    warnings.push(`storage list failed (${bucket}/${current}): ${msg}`);
                }
                break;
            }
            if (!Array.isArray(data) || data.length === 0) {
                break;
            }
            for (const entry of data) {
                const name = typeof entry?.name === 'string' ? entry.name.trim() : '';
                if (!name)
                    continue;
                const fullPath = `${current}/${name}`;
                // Supabase returns folders with id === null and metadata === null
                if (entry.id === null || entry.metadata === null) {
                    queue.push(fullPath);
                }
                else {
                    objects.push(fullPath);
                }
            }
            if (data.length < limit) {
                break;
            }
            offset += limit;
        }
    }
    return objects;
}
async function removeSupabaseBatch(supabase, bucket, paths, warnings) {
    const unique = Array.from(new Set(paths.map((p) => normalizeRelativeSegments(p)).filter((p) => Boolean(p))));
    if (unique.length === 0)
        return 0;
    let removed = 0;
    for (let i = 0; i < unique.length; i += 100) {
        const batch = unique.slice(i, i + 100);
        const { error } = await supabase.storage.from(bucket).remove(batch);
        if (error) {
            const msg = String(error.message || '');
            if (!/not found|does not exist/i.test(msg)) {
                warnings.push(`storage remove failed (${bucket}): ${msg}`);
            }
        }
        else {
            removed += batch.length;
        }
    }
    return removed;
}
export class DairyArtifactCleanupService {
    static async cleanupDairyArtifacts(params) {
        const dairyId = String(params.dairyId || '').trim();
        const warnings = [];
        let localFilesRemoved = 0;
        let supabaseObjectsRemoved = 0;
        if (!UUID_REGEX.test(dairyId)) {
            warnings.push(`Skipped artifact cleanup: invalid dairy UUID '${dairyId}'`);
            return { localFilesRemoved, supabaseObjectsRemoved, warnings };
        }
        const storageRoot = path.resolve(params.storageRoot || path.resolve(process.cwd(), 'storage'));
        const productBucket = process.env.PRODUCT_IMAGES_BUCKET || 'product_images';
        const supportBucket = 'support_attachments';
        const billingBucket = 'billing_statements';
        const productLocalRoot = path.join(storageRoot, 'product_images');
        const supportLocalRoot = path.join(storageRoot, 'support_attachments');
        const billingLocalRoot = path.join(storageRoot, 'billing_statements');
        const supabaseTargets = new Map();
        const addSupabaseTarget = (bucket, objectPath) => {
            if (!objectPath)
                return;
            const normalized = normalizeRelativeSegments(objectPath);
            if (!normalized)
                return;
            let set = supabaseTargets.get(bucket);
            if (!set) {
                set = new Set();
                supabaseTargets.set(bucket, set);
            }
            set.add(normalized);
        };
        // 1. Local folder cleanup scoped strictly to this dairyId
        try {
            localFilesRemoved += removeLocalDirectorySafely(productLocalRoot, path.join(productLocalRoot, 'dairy-store', dairyId));
            localFilesRemoved += removeLocalDirectorySafely(supportLocalRoot, path.join(supportLocalRoot, dairyId));
        }
        catch (err) {
            warnings.push(`local directory cleanup error: ${err?.message || String(err)}`);
        }
        // 2. Billing statements referenced by this dairy's tenant monthly_bills
        for (const ref of params.billingStatements || []) {
            const billId = String(ref?.billId || '').trim();
            if (billId && SAFE_OBJECT_NAME_REGEX.test(billId)) {
                try {
                    localFilesRemoved += removeLocalFileSafely(billingLocalRoot, path.join(billingLocalRoot, `${billId}.pdf`));
                }
                catch (err) {
                    warnings.push(`local billing statement cleanup error (${billId}): ${err?.message || String(err)}`);
                }
                addSupabaseTarget(billingBucket, `statements/${billId}.pdf`);
            }
            const rawPath = String(ref?.storagePath || '').trim();
            if (rawPath.startsWith('supabase://')) {
                const rest = rawPath.slice('supabase://'.length);
                const slash = rest.indexOf('/');
                if (slash > 0) {
                    addSupabaseTarget(rest.slice(0, slash), rest.slice(slash + 1));
                }
            }
            else if (rawPath && !rawPath.startsWith('local://')) {
                const resolved = path.resolve(rawPath);
                if (resolved.startsWith(billingLocalRoot + path.sep)) {
                    try {
                        localFilesRemoved += removeLocalFileSafely(billingLocalRoot, resolved);
                    }
                    catch (err) {
                        warnings.push(`local billing path cleanup error: ${err?.message || String(err)}`);
                    }
                }
            }
        }
        // 3. Explicit extra storage keys collected from central DB rows before deletion
        for (const key of params.extraStorageKeys || []) {
            const rawKey = String(key || '').trim();
            if (!rawKey)
                continue;
            if (rawKey.startsWith('supabase://')) {
                const rest = rawKey.slice('supabase://'.length);
                const slash = rest.indexOf('/');
                if (slash > 0) {
                    const bucket = rest.slice(0, slash);
                    const objPath = rest.slice(slash + 1);
                    // Only allow removing objects explicitly scoped to this dairyId
                    if (objPath.includes(dairyId)) {
                        addSupabaseTarget(bucket, objPath);
                    }
                }
            }
            else if (rawKey.startsWith('local://')) {
                const rel = normalizeRelativeSegments(rawKey.slice('local://'.length));
                if (rel && rel.includes(dairyId)) {
                    for (const rootCandidate of [productLocalRoot, supportLocalRoot, billingLocalRoot]) {
                        const candidate = path.resolve(rootCandidate, rel);
                        if (candidate.startsWith(rootCandidate + path.sep) && fs.existsSync(candidate)) {
                            try {
                                localFilesRemoved += removeLocalFileSafely(rootCandidate, candidate);
                            }
                            catch (err) {
                                warnings.push(`local key cleanup error: ${err?.message || String(err)}`);
                            }
                        }
                    }
                }
            }
        }
        // 4. Remote Supabase Storage cleanup (best-effort, non-blocking)
        const shouldCleanSupabase = !params.skipSupabaseStorage &&
            Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
        if (shouldCleanSupabase) {
            try {
                const supabase = getAdminSupabaseClient();
                const productPrefix = `dairy-store/${dairyId}`;
                const supportPrefix = `${dairyId}`;
                const [productObjects, supportObjects] = await Promise.all([
                    listSupabaseObjectsRecursive(supabase, productBucket, productPrefix, warnings),
                    listSupabaseObjectsRecursive(supabase, supportBucket, supportPrefix, warnings),
                ]);
                for (const obj of productObjects)
                    addSupabaseTarget(productBucket, obj);
                for (const obj of supportObjects)
                    addSupabaseTarget(supportBucket, obj);
                for (const [bucket, pathSet] of supabaseTargets.entries()) {
                    supabaseObjectsRemoved += await removeSupabaseBatch(supabase, bucket, Array.from(pathSet), warnings);
                }
            }
            catch (err) {
                warnings.push(`supabase storage cleanup error: ${err?.message || String(err)}`);
            }
        }
        if (warnings.length > 0) {
            logger.warn({ dairyId, localFilesRemoved, supabaseObjectsRemoved, warnings }, 'Dairy artifact cleanup completed with warnings.');
        }
        else {
            logger.info({ dairyId, localFilesRemoved, supabaseObjectsRemoved }, 'Dairy artifact cleanup completed.');
        }
        return { localFilesRemoved, supabaseObjectsRemoved, warnings };
    }
}
//# sourceMappingURL=DairyArtifactCleanupService.js.map