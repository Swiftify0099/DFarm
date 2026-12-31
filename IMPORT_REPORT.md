# DFarm Central Store — Catalog Import Report

- Mode: **EXECUTE**
- Timestamp: `2026-12-31T18:04:37.221Z`
- Total categories discovered: **7**
- Total active categories: **7**
- Existing product count (before import): **1**
- Default warehouse location: **DFarm Central Warehouse** (`99a220f4-f1fc-44a7-8621-fc15dfb8c3ad`)
- New products created: **20**
- Planned (dry-run): **0**
- Duplicate products skipped: **1**
- Inactive category skips: **0**
- Missing/invalid categories: **0**
- Successful image uploads: **9**
- Failed image uploads: **11**
- API errors: **0**

## Final Category-Wise Product Counts

| Category | ID | Active | Product Count |
|---|---|---|---:|
| Fresh Dairy Products | `efaf6c44-36ba-4f5a-baba-96451b33df8f` | YES | 3 |
| Curd & Yogurt | `520ba0a4-ca70-46c9-9616-0c9dfa9641ed` | YES | 3 |
| Paneer & Cheese | `ef8d3500-056b-4fc5-8d83-01b335bb481e` | YES | 3 |
| Ghee & Butter | `ff6c7181-1931-4b83-a321-78e02c3f917f` | YES | 3 |
| Other Dairy Products | `b6e33004-f593-4d31-a41a-f0fc0a880e8a` | YES | 3 |
| Dairy Sweets & Beverages | `fa7beffd-7b8f-405a-8a3f-9e8476ec9aac` | YES | 3 |
| Ghee & Butter Products | `27330e74-9a8c-4816-b933-161e34f1843a` | YES | 3 |

## Created Products

| SKU | Product ID | Name | Category | Image Uploaded |
|---|---|---|---|---|
| `DF-BUF-MILK-500` | `291ddf61-a4e5-4c05-9ee3-1ef9ff39c43c` | Fresh Buffalo Milk | Fresh Dairy Products | YES |
| `DF-TONED-MILK-1L` | `a37745e0-4262-4441-9f6d-54aed2ef4039` | Toned Milk | Fresh Dairy Products | YES |
| `DF-DAHI-500G` | `37899a37-dfc0-4903-9e0f-93e59834fef7` | Fresh Dahi | Curd & Yogurt | YES |
| `DF-CURD-1KG` | `a589d9ea-d4a0-41de-9207-e9c5a5ba37ac` | Plain Curd | Curd & Yogurt | PENDING |
| `DF-PRO-YOGURT-200G` | `adbbfba8-bf30-40e5-9258-9e4b91989705` | Probiotic Yogurt | Curd & Yogurt | YES |
| `DF-PANEER-200G` | `a1ae4261-bd78-44f3-a258-a3c027008dc1` | Fresh Paneer | Paneer & Cheese | YES |
| `DF-MOZZ-CHEESE-200G` | `358e40c7-c573-442b-bdd1-5f38e90b2fb9` | Mozzarella Cheese | Paneer & Cheese | YES |
| `DF-CHEESE-CUBES-200G` | `3c029de1-8360-4a04-a35d-037952429ab6` | Processed Cheese Cubes | Paneer & Cheese | YES |
| `DF-COW-GHEE-500G` | `65cd4874-fb13-4944-a98c-0c729f81219d` | Pure Cow Ghee | Ghee & Butter | PENDING |
| `DF-BUF-GHEE-500G` | `986b114c-70d3-4853-9651-23522c9ec723` | Buffalo Ghee | Ghee & Butter | YES |
| `DF-WHITE-BUTTER-200G` | `069bae1c-1813-4ee1-bb52-ba5b871571fd` | Fresh White Butter | Ghee & Butter | YES |
| `DF-KHOYA-250G` | `4afd42c2-f626-423b-92cc-b89eaf2ba0d0` | Fresh Khoya | Other Dairy Products | PENDING |
| `DF-CREAM-250ML` | `7f1be348-0a5d-4e61-a0d9-db7730e2a041` | Fresh Dairy Cream | Other Dairy Products | PENDING |
| `DF-SMP-500G` | `3a91dbcc-b543-4dae-9caf-a60e67ad9ed2` | Skimmed Milk Powder | Other Dairy Products | PENDING |
| `DF-SHRIKHAND-500G` | `4ff27808-2319-4105-ab0f-c3ac64033974` | Kesar Shrikhand | Dairy Sweets & Beverages | PENDING |
| `DF-MANGO-LASSI-200ML` | `4b4476fb-9e79-46d1-9dd4-eb9b9bf4c34a` | Mango Lassi | Dairy Sweets & Beverages | PENDING |
| `DF-BASUNDI-250ML` | `2d885f01-9155-42b8-a48a-18fdc7332153` | Traditional Basundi | Dairy Sweets & Beverages | PENDING |
| `DF-SALTED-BUTTER-100G` | `d8f74756-8a87-42f1-83d5-dd2348e7121c` | Salted Butter | Ghee & Butter Products | PENDING |
| `DF-UNSALTED-BUTTER-100G` | `6f7d5b65-92fc-4169-88a5-ad5d54667fdb` | Unsalted Butter | Ghee & Butter Products | PENDING |
| `DF-TABLE-BUTTER-500G` | `39fe5812-b12b-46bf-9c18-0e7071cffcaa` | Table Butter | Ghee & Butter Products | PENDING |

## Skipped Duplicates

- `DF-COW-MILK-500` (Fresh Cow Milk): SKU already exists

## Image Upload Failures

- `DF-CURD-1KG` (productId: `a589d9ea-d4a0-41de-9207-e9c5a5ba37ac`): Image file missing (awaiting image-generation quota reset; no placeholder uploaded)
- `DF-COW-GHEE-500G` (productId: `65cd4874-fb13-4944-a98c-0c729f81219d`): Image file missing (awaiting image-generation quota reset; no placeholder uploaded)
- `DF-KHOYA-250G` (productId: `4afd42c2-f626-423b-92cc-b89eaf2ba0d0`): Image file missing (awaiting image-generation quota reset; no placeholder uploaded)
- `DF-CREAM-250ML` (productId: `7f1be348-0a5d-4e61-a0d9-db7730e2a041`): Image file missing (awaiting image-generation quota reset; no placeholder uploaded)
- `DF-SMP-500G` (productId: `3a91dbcc-b543-4dae-9caf-a60e67ad9ed2`): Image file missing (awaiting image-generation quota reset; no placeholder uploaded)
- `DF-SHRIKHAND-500G` (productId: `4ff27808-2319-4105-ab0f-c3ac64033974`): Image file missing (awaiting image-generation quota reset; no placeholder uploaded)
- `DF-MANGO-LASSI-200ML` (productId: `4b4476fb-9e79-46d1-9dd4-eb9b9bf4c34a`): Image file missing (awaiting image-generation quota reset; no placeholder uploaded)
- `DF-BASUNDI-250ML` (productId: `2d885f01-9155-42b8-a48a-18fdc7332153`): Image file missing (awaiting image-generation quota reset; no placeholder uploaded)
- `DF-SALTED-BUTTER-100G` (productId: `d8f74756-8a87-42f1-83d5-dd2348e7121c`): Image file missing (awaiting image-generation quota reset; no placeholder uploaded)
- `DF-UNSALTED-BUTTER-100G` (productId: `6f7d5b65-92fc-4169-88a5-ad5d54667fdb`): Image file missing (awaiting image-generation quota reset; no placeholder uploaded)
- `DF-TABLE-BUTTER-500G` (productId: `39fe5812-b12b-46bf-9c18-0e7071cffcaa`): Image file missing (awaiting image-generation quota reset; no placeholder uploaded)

## Signed Image URL Verification

- `DF-BUF-MILK-500`: HTTP 200 (image/webp)
- `DF-TONED-MILK-1L`: HTTP 200 (image/webp)
- `DF-DAHI-500G`: HTTP 200 (image/webp)
- `DF-PRO-YOGURT-200G`: HTTP 200 (image/webp)
- `DF-PANEER-200G`: HTTP 200 (image/webp)
- `DF-MOZZ-CHEESE-200G`: HTTP 200 (image/webp)
- `DF-CHEESE-CUBES-200G`: HTTP 200 (image/webp)
- `DF-BUF-GHEE-500G`: HTTP 200 (image/webp)
- `DF-WHITE-BUTTER-200G`: HTTP 200 (image/webp)
