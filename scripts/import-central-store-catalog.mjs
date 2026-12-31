#!/usr/bin/env node
/**
 * DFarm Central Store — Safe Catalog Dry-Run & Live Importer
 *
 * Default mode is --dry-run (reads live API if DFARM_TOKEN is set; zero mutations).
 * Pass --execute together with DFARM_TOKEN env var to create products and upload images.
 *
 * Security guarantees:
 * - Never prints, logs, or writes DFARM_TOKEN or any secret.
 * - Never creates, modifies, or deletes categories.
 * - Never updates or deletes existing products.
 * - Deduplicates by exact SKU (case-insensitive) AND (categoryId, normalizedName, normalizedPackSize).
 * - Checks GET /products?includeInactive=true before retrying POST on timeout.
 * - Retains productId when image upload fails so retrying never recreates the product.
 */

import fs from 'node:fs';
import path from 'node:path';

const ALLOWED_UNITS = new Set(['LITRE', 'ML', 'KG', 'GRAM', 'PACK', 'PIECE', 'JAR', 'BOTTLE']);
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const REQUEST_TIMEOUT_MS = 25000;

const args = process.argv.slice(2);
const execute = args.includes('--execute');
const rootDir = process.cwd();
const planPath = path.resolve(rootDir, 'PRODUCT_IMPORT_PLAN.json');
const reportPath = path.resolve(rootDir, 'IMPORT_REPORT.md');
const categoryAnalysisPath = path.resolve(rootDir, 'CATEGORY_ANALYSIS.md');

const plan = JSON.parse(fs.readFileSync(planPath, 'utf8'));
const baseUrl = String(process.env.DFARM_BASE_URL || plan.baseUrl || '').replace(/\/+$/, '');
const rawToken = String(process.env.DFARM_TOKEN || '').trim();
const token = rawToken.replace(/^Bearer\s+/i, '').trim();

function norm(s) {
  return String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function normPack(s) {
  return String(s || '').trim().toLowerCase().replace(/\s+/g, '');
}

async function apiFetch(endpoint, { method = 'GET', body = undefined } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const headers = {
      Authorization: `Bearer ${token}`,
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    };
    const res = await fetch(`${baseUrl}${endpoint}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    return { status: res.status, ok: res.ok, json, rawText: text };
  } finally {
    clearTimeout(timer);
  }
}

function checkLocalImage(relPath) {
  const abs = path.resolve(rootDir, relPath);
  if (!fs.existsSync(abs)) {
    return { exists: false, abs, bytes: 0, error: 'Image file missing' };
  }
  const buf = fs.readFileSync(abs);
  if (buf.length === 0 || buf.length > MAX_IMAGE_BYTES) {
    return { exists: true, abs, bytes: buf.length, error: `Invalid size: ${buf.length} bytes` };
  }
  const isWebp =
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP';
  if (!isWebp) {
    return { exists: true, abs, bytes: buf.length, error: 'Not a valid WEBP RIFF/WEBP binary' };
  }
  return { exists: true, abs, bytes: buf.length, buffer: buf, error: null };
}

async function main() {
  if (!token || token === 'undefined' || token === 'null' || token.split('.').length !== 3) {
    console.error('AUTH_REQUIRED: DFARM_TOKEN must be a valid Super Admin JWT (three dot-separated parts, without quotes or "Bearer ").');
    console.error('Example (PowerShell): $env:DFARM_TOKEN = (Get-Clipboard).Trim(); node scripts/import-central-store-catalog.mjs');
    return 1;
  }

  console.log(`Mode: ${execute ? 'EXECUTE (LIVE MUTATIONS)' : 'DRY-RUN (READ-ONLY)'}`);
  console.log(`Base URL: ${baseUrl}`);

  // Phase 1: Live categories & default warehouse location
  const [catRes, locRes, prodRes] = await Promise.all([
    apiFetch('/categories'),
    apiFetch('/locations'),
    apiFetch('/products?includeInactive=true'),
  ]);

  if (catRes.status === 401 || locRes.status === 401 || prodRes.status === 401) {
    console.error('AUTH_FAILED: Received 401 Unauthorized from live backend. Stopping immediately.');
    return 1;
  }
  if (!catRes.ok) {
    console.error(`GET /categories failed (${catRes.status}):`, catRes.json?.error?.message || catRes.rawText.slice(0, 200));
    return 1;
  }
  if (!locRes.ok) {
    console.error(`GET /locations failed (${locRes.status}):`, locRes.json?.error?.message || locRes.rawText.slice(0, 200));
    return 1;
  }
  if (!prodRes.ok) {
    console.error(`GET /products?includeInactive=true failed (${prodRes.status}):`, prodRes.json?.error?.message || prodRes.rawText.slice(0, 200));
    return 1;
  }

  const categories = Array.isArray(catRes.json?.data) ? catRes.json.data : [];
  const activeCategories = categories.filter((c) => c.isActive !== false);
  const locations = Array.isArray(locRes.json?.data) ? locRes.json.data : [];
  const defaultLocation = locations.find((l) => l.isDefault && l.isActive) || locations.find((l) => l.isActive);
  if (!defaultLocation?.id) {
    console.error('INVALID_LOCATION: No active default DFarm Central Warehouse location found. Stopping.');
    return 1;
  }

  const existingProducts = Array.isArray(prodRes.json?.data?.products)
    ? prodRes.json.data.products
    : Array.isArray(prodRes.json?.data)
      ? prodRes.json.data
      : [];

  const catById = new Map(categories.map((c) => [c.id, c]));
  const catByName = new Map(categories.map((c) => [norm(c.name), c]));
  const existingSkus = new Set(existingProducts.map((p) => String(p.sku || '').trim().toUpperCase()));
  const existingNamePackKeys = new Set(
    existingProducts.map((p) => `${p.categoryId || ''}::${norm(p.name)}::${normPack(p.packSize)}`)
  );

  // Update CATEGORY_ANALYSIS.md with live data
  const catLines = [
    '# DFarm Central Store — Live Category Analysis',
    '',
    `- Verified at: \`${new Date().toISOString()}\``,
    `- Total categories discovered: **${categories.length}**`,
    `- Active categories: **${activeCategories.length}**`,
    `- Default warehouse location: **${defaultLocation.name}** (\`${defaultLocation.id}\`, code \`${defaultLocation.code}\`)`,
    `- Existing products (incl. inactive): **${existingProducts.length}**`,
    '',
    '| # | Name | ID | Slug | Sort | Active | Existing Products |',
    '|---:|---|---|---|---:|---|---:|',
    ...categories.map((c, i) => {
      const count = existingProducts.filter((p) => p.categoryId === c.id).length;
      return `| ${i + 1} | ${c.name} | \`${c.id}\` | \`${c.slug}\` | ${c.sortOrder ?? 0} | ${c.isActive !== false ? 'YES' : 'NO'} | ${count} |`;
    }),
    '',
  ];
  fs.writeFileSync(categoryAnalysisPath, catLines.join('\n'), 'utf8');

  const outcomes = {
    created: [],
    skippedDuplicates: [],
    skippedInactiveCat: [],
    missingInvalidCat: [],
    imageUploaded: [],
    imageFailed: [],
    apiErrors: [],
    dryRunPlanned: [],
  };

  for (const item of plan.products) {
    const sku = String(item.sku || '').trim().toUpperCase();
    if (!ALLOWED_UNITS.has(String(item.unit || '').toUpperCase())) {
      outcomes.apiErrors.push({ sku, step: 'validate', error: `Invalid unit: ${item.unit}` });
      continue;
    }

    const cat =
      catById.get(item.referenceCategoryId) || catByName.get(norm(item.categoryName)) || null;
    if (!cat) {
      outcomes.missingInvalidCat.push({ sku, name: item.name, expectedCategory: item.categoryName });
      continue;
    }
    if (cat.isActive === false) {
      outcomes.skippedInactiveCat.push({ sku, name: item.name, categoryName: cat.name });
      continue;
    }

    const dupBySku = existingSkus.has(sku);
    const dupKey = `${cat.id}::${norm(item.name)}::${normPack(item.packSize)}`;
    const dupByNamePack = existingNamePackKeys.has(dupKey);
    if (dupBySku || dupByNamePack) {
      outcomes.skippedDuplicates.push({
        sku,
        name: item.name,
        categoryName: cat.name,
        reason: dupBySku ? 'SKU already exists' : 'Product name + packSize already exists in category',
      });
      continue;
    }

    const imgCheck = checkLocalImage(item.imagePath);
    if (!execute) {
      outcomes.dryRunPlanned.push({
        sku,
        name: item.name,
        categoryId: cat.id,
        categoryName: cat.name,
        locationId: defaultLocation.id,
        price: item.sellingPrice,
        unit: item.unit,
        packSize: item.packSize,
        imageReady: !imgCheck.error,
        imageInfo: imgCheck.error || `${(imgCheck.bytes / 1024).toFixed(1)} KB`,
      });
      continue;
    }

    const payload = {
      name: item.name,
      sku,
      description: item.description,
      categoryId: cat.id,
      locationId: defaultLocation.id,
      sellingPrice: Number(item.sellingPrice),
      unit: item.unit,
      packSize: item.packSize,
      openingStock: Number(item.openingStock),
      lowStockThreshold: Number(item.lowStockThreshold),
      availabilityStatus: item.availabilityStatus || 'AVAILABLE',
      visibilityStatus: item.visibilityStatus || 'VISIBLE',
      isActive: item.isActive !== false,
    };

    let createdProduct = null;
    try {
      const res = await apiFetch('/products', { method: 'POST', body: payload });
      if (res.status === 401) {
        console.error('AUTH_FAILED during POST /products. Stopping immediately.');
        return 1;
      }
      if (res.status === 409) {
        outcomes.skippedDuplicates.push({ sku, name: item.name, categoryName: cat.name, reason: '409 duplicate SKU' });
        existingSkus.add(sku);
        continue;
      }
      if (!res.ok || !res.json?.data?.id) {
        outcomes.apiErrors.push({
          sku,
          step: 'create',
          error: `HTTP ${res.status}: ${res.json?.error?.message || res.rawText.slice(0, 200)}`,
        });
        continue;
      }
      createdProduct = res.json.data;
      existingSkus.add(sku);
      existingNamePackKeys.add(dupKey);
      outcomes.created.push({ sku, id: createdProduct.id, name: item.name, categoryName: cat.name });
    } catch (err) {
      // Timeout safety check: inspect GET /products before giving up or retrying
      const checkRes = await apiFetch('/products?includeInactive=true').catch(() => null);
      const found = checkRes?.json?.data?.products?.find(
        (p) => String(p.sku || '').toUpperCase() === sku
      );
      if (found?.id) {
        createdProduct = found;
        existingSkus.add(sku);
        existingNamePackKeys.add(dupKey);
        outcomes.created.push({ sku, id: found.id, name: item.name, categoryName: cat.name, note: 'Recovered after timeout' });
      } else {
        outcomes.apiErrors.push({ sku, step: 'create_timeout', error: err?.message || String(err) });
        continue;
      }
    }

    if (imgCheck.error && createdProduct?.id) {
      outcomes.imageFailed.push({
        sku,
        productId: createdProduct.id,
        error: `${imgCheck.error} (awaiting image-generation quota reset; no placeholder uploaded)`,
      });
      console.log(`[OK] ${sku} (${createdProduct.id}) created (image pending quota reset)`);
    } else if (!imgCheck.error && imgCheck.buffer && createdProduct?.id) {
      const uploadPayload = {
        filename: path.basename(item.imagePath),
        mimeType: 'image/webp',
        contentBase64: imgCheck.buffer.toString('base64'),
      };
      let uploaded = false;
      for (let attempt = 1; attempt <= 2; attempt++) {
        try {
          const imgRes = await apiFetch(`/products/${encodeURIComponent(createdProduct.id)}/image`, {
            method: 'POST',
            body: uploadPayload,
          });
          if (imgRes.status === 401) {
            console.error('AUTH_FAILED during image upload. Stopping immediately.');
            return 1;
          }
          if (imgRes.ok && imgRes.json?.data?.hasImage) {
            outcomes.imageUploaded.push({
              sku,
              id: createdProduct.id,
              imageUrl: imgRes.json.data.imageUrl,
            });
            uploaded = true;
            break;
          }
          if (attempt === 2) {
            outcomes.imageFailed.push({
              sku,
              productId: createdProduct.id,
              error: `HTTP ${imgRes.status}: ${imgRes.json?.error?.message || imgRes.rawText.slice(0, 200)}`,
            });
          }
        } catch (err) {
          if (attempt === 2) {
            outcomes.imageFailed.push({
              sku,
              productId: createdProduct.id,
              error: err?.message || String(err),
            });
          }
        }
      }
      if (uploaded) {
        console.log(`[OK] ${sku} (${createdProduct.id}) + image uploaded`);
      } else {
        console.warn(`[WARN] ${sku} (${createdProduct.id}) created but image upload failed`);
      }
    }
  }

  // Phase 10 verification
  let finalProducts = existingProducts;
  const signedImageChecks = [];
  if (execute) {
    const verifyRes = await apiFetch('/products?includeInactive=true');
    if (verifyRes.ok) {
      finalProducts = verifyRes.json?.data?.products || [];
      const apiOrigin = baseUrl.replace(/\/api\/v1\/.*$/, '');
      for (const created of outcomes.created) {
        const p = finalProducts.find((x) => x.id === created.id);
        if (p?.imageUrl) {
          const url = /^https?:\/\//i.test(p.imageUrl) ? p.imageUrl : `${apiOrigin}${p.imageUrl}`;
          try {
            const g = await fetch(url);
            signedImageChecks.push({ sku: created.sku, status: g.status, contentType: g.headers.get('content-type') });
          } catch (err) {
            signedImageChecks.push({ sku: created.sku, status: 0, error: err?.message });
          }
        }
      }
    }
  }

  const lines = [
    '# DFarm Central Store — Catalog Import Report',
    '',
    `- Mode: **${execute ? 'EXECUTE' : 'DRY-RUN'}**`,
    `- Timestamp: \`${new Date().toISOString()}\``,
    `- Total categories discovered: **${categories.length}**`,
    `- Total active categories: **${activeCategories.length}**`,
    `- Existing product count (before import): **${existingProducts.length}**`,
    `- Default warehouse location: **${defaultLocation.name}** (\`${defaultLocation.id}\`)`,
    `- New products created: **${outcomes.created.length}**`,
    `- Planned (dry-run): **${outcomes.dryRunPlanned.length}**`,
    `- Duplicate products skipped: **${outcomes.skippedDuplicates.length}**`,
    `- Inactive category skips: **${outcomes.skippedInactiveCat.length}**`,
    `- Missing/invalid categories: **${outcomes.missingInvalidCat.length}**`,
    `- Successful image uploads: **${outcomes.imageUploaded.length}**`,
    `- Failed image uploads: **${outcomes.imageFailed.length}**`,
    `- API errors: **${outcomes.apiErrors.length}**`,
    '',
    '## Final Category-Wise Product Counts',
    '',
    '| Category | ID | Active | Product Count |',
    '|---|---|---|---:|',
    ...categories.map((c) => {
      const cnt = finalProducts.filter((p) => p.categoryId === c.id).length;
      return `| ${c.name} | \`${c.id}\` | ${c.isActive !== false ? 'YES' : 'NO'} | ${cnt} |`;
    }),
    '',
  ];

  if (outcomes.dryRunPlanned.length > 0) {
    lines.push('## Dry-Run Plan', '', '| SKU | Name | Category | Price (INR) | Unit | Pack | Image |', '|---|---|---|---:|---|---|---|');
    for (const r of outcomes.dryRunPlanned) {
      lines.push(`| \`${r.sku}\` | ${r.name} | ${r.categoryName} | ${r.price} | ${r.unit} | ${r.packSize} | ${r.imageReady ? `READY (${r.imageInfo})` : `MISSING (${r.imageInfo})`} |`);
    }
    lines.push('');
  }
  if (outcomes.created.length > 0) {
    lines.push('## Created Products', '', '| SKU | Product ID | Name | Category | Image Uploaded |', '|---|---|---|---|---|');
    const uploadedSet = new Set(outcomes.imageUploaded.map((u) => u.sku));
    for (const c of outcomes.created) {
      lines.push(`| \`${c.sku}\` | \`${c.id}\` | ${c.name} | ${c.categoryName} | ${uploadedSet.has(c.sku) ? 'YES' : 'PENDING'} |`);
    }
    lines.push('');
  }
  if (outcomes.skippedDuplicates.length > 0) {
    lines.push('## Skipped Duplicates', '', ...outcomes.skippedDuplicates.map((d) => `- \`${d.sku}\` (${d.name}): ${d.reason}`), '');
  }
  if (outcomes.imageFailed.length > 0) {
    lines.push('## Image Upload Failures', '', ...outcomes.imageFailed.map((f) => `- \`${f.sku}\` (productId: \`${f.productId || 'none'}\`): ${f.error}`), '');
  }
  if (outcomes.apiErrors.length > 0) {
    lines.push('## API Errors', '', ...outcomes.apiErrors.map((e) => `- \`${e.sku}\` [${e.step}]: ${e.error}`), '');
  }
  if (signedImageChecks.length > 0) {
    lines.push('## Signed Image URL Verification', '', ...signedImageChecks.map((c) => `- \`${c.sku}\`: HTTP ${c.status} (${c.contentType || c.error || 'n/a'})`), '');
  }

  fs.writeFileSync(reportPath, lines.join('\n'), 'utf8');
  console.log(`Report written to ${reportPath}`);
  return outcomes.apiErrors.length > 0 || outcomes.imageFailed.length > 0 ? 1 : 0;
}

main().then((code) => process.exit(code)).catch((err) => {
  console.error('Fatal error:', err?.message || String(err));
  process.exit(1);
});
