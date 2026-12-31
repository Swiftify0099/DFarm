import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import {
  ClayBadge,
  ClayButton,
  ClayCard,
  DFARM_COLORS,
  DFARM_RADIUS,
  DFARM_TYPOGRAPHY,
} from '../../design-system';
import { API_BASE_URL, apiClient } from '../../services/api-client';
import { useAuth } from '../../features/auth/useAuth';
import { hasEffectivePermission } from '../../features/auth/unified/permissions';
import { useCustomerTranslation } from '../../features/i18n/useCustomerLanguage';

const UNIT_OPTIONS = ['PACK', 'PIECE', 'LITRE', 'ML', 'KG', 'GRAM', 'JAR', 'BOTTLE'] as const;
const AVAILABILITY_OPTIONS = ['AVAILABLE', 'OUT_OF_STOCK', 'UNAVAILABLE'] as const;

function resolveImageUrl(signedPath?: string | null): string | null {
  if (!signedPath) return null;
  if (/^https?:\/\//i.test(signedPath)) return signedPath;
  const origin = API_BASE_URL.replace(/\/api\/v1\/?$/, '');
  return `${origin}${signedPath.startsWith('/') ? '' : '/'}${signedPath}`;
}

export const DairyStoreMobileView: React.FC = () => {
  const router = useRouter();
  const qc = useQueryClient();
  const { session } = useAuth();
  const { t } = useCustomerTranslation();
  const canManage = hasEffectivePermission(session?.permissions, 'dairy_store:manage');

  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [formVisible, setFormVisible] = useState(false);
  const [editing, setEditing] = useState<any | null>(null);
  const [name, setName] = useState('');
  const [sku, setSku] = useState('');
  const [description, setDescription] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [price, setPrice] = useState('');
  const [unit, setUnit] = useState<string>('PACK');
  const [packSize, setPackSize] = useState('');
  const [openingStock, setOpeningStock] = useState('0');
  const [lowThreshold, setLowThreshold] = useState('5');
  const [pickedImage, setPickedImage] = useState<{
    filename: string;
    mimeType: string;
    contentBase64: string;
  } | null>(null);

  const [stockTarget, setStockTarget] = useState<any | null>(null);
  const [stockMode, setStockMode] = useState<'ADD' | 'SUB' | 'SET'>('ADD');
  const [stockQty, setStockQty] = useState('');
  const [stockReason, setStockReason] = useState('');

  const [priceTarget, setPriceTarget] = useState<any | null>(null);
  const [newPrice, setNewPrice] = useState('');

  const [createdCategories, setCreatedCategories] = useState<any[]>([]);
  const [inlineCategoryOpen, setInlineCategoryOpen] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [categoryError, setCategoryError] = useState<string | null>(null);

  const accessQuery = useQuery({
    queryKey: ['dairyStoreAccess', session?.dairyId],
    queryFn: async () => {
      const res = await apiClient.get('/dairy-store/access');
      return res.data?.data as {
        organizationId: string;
        hasOwnShop: boolean;
        canRead: boolean;
        canManage: boolean;
        dairyStatus: string;
      };
    },
    enabled: Boolean(session?.token),
  });

  const shopEnabled =
    accessQuery.data?.hasOwnShop === true && accessQuery.data?.dairyStatus === 'ACTIVE';

  const milkOfferingsQuery = useQuery({
    queryKey: ['dairyStoreMilkOfferings', session?.dairyId],
    queryFn: async () => {
      const res = await apiClient.get('/dairy-store/milk-offerings');
      return Array.isArray(res.data?.data) ? res.data.data : [];
    },
    enabled: Boolean(session?.token),
  });

  const productsQuery = useQuery({
    queryKey: ['dairyStoreProducts', session?.dairyId, search, selectedCategory],
    queryFn: async () => {
      const params: Record<string, string> = {};
      if (search.trim()) params.search = search.trim();
      if (selectedCategory !== 'ALL') params.categoryId = selectedCategory;
      const res = await apiClient.get('/dairy-store/products', { params });
      return res.data?.data as { products: any[]; summary: any; categories: any[] };
    },
    enabled: Boolean(session?.token && shopEnabled),
  });

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['dairyStoreProducts'] });
    qc.invalidateQueries({ queryKey: ['dairyStoreAccess'] });
  };

  const pickProductImage = async (targetProductId?: string) => {
    let ImagePicker: typeof import('expo-image-picker');
    try {
      // Lazy require prevents Jest/CJS parse errors and mirrors RateChartsModuleView.tsx
      ImagePicker = require('expo-image-picker') as typeof import('expo-image-picker');
    } catch {
      setFeedback({
        type: 'error',
        text: 'Native image picker module is unavailable in this build.',
      });
      return;
    }
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      setFeedback({ type: 'error', text: 'Photo library permission is required to select a product image.' });
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.75,
      base64: true,
    });
    if (result.canceled || !result.assets?.[0]) return;
    const asset = result.assets[0];
    if (!asset.base64) {
      setFeedback({ type: 'error', text: 'Unable to read image data. Please pick a JPEG, PNG, or WEBP file.' });
      return;
    }
    const mime = (asset.mimeType || 'image/jpeg').toLowerCase();
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(mime)) {
      setFeedback({ type: 'error', text: 'Only JPEG, PNG, and WEBP images are supported.' });
      return;
    }
    const payload = {
      filename: asset.fileName || `product-${Date.now()}.${mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg'}`,
      mimeType: mime,
      contentBase64: asset.base64,
    };
    if (targetProductId) {
      try {
        await apiClient.post(`/dairy-store/products/${encodeURIComponent(targetProductId)}/image`, payload);
        invalidate();
        setFeedback({ type: 'success', text: 'Product image updated successfully.' });
      } catch (err: any) {
        setFeedback({ type: 'error', text: err?.message || 'Image upload failed.' });
      }
    } else {
      setPickedImage(payload);
    }
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!name.trim() || name.trim().length < 2) {
        throw new Error('Enter a valid product name (min 2 chars).');
      }
      if (editing) {
        const res = await apiClient.patch(`/dairy-store/products/${encodeURIComponent(editing.id)}`, {
          name: name.trim(),
          description: description.trim() || null,
          categoryId: categoryId || null,
          unit,
          packSize: packSize.trim() || null,
          lowStockThreshold: Number(lowThreshold || 0),
          expectedVersion: editing.version,
        });
        if (pickedImage) {
          await apiClient.post(`/dairy-store/products/${encodeURIComponent(editing.id)}/image`, pickedImage);
        }
        return res.data?.data;
      }
      const priceNum = Number(price);
      if (!Number.isFinite(priceNum) || priceNum < 0) {
        throw new Error('Enter a valid non-negative selling price.');
      }
      const cleanSku = sku.trim().toUpperCase();
      if (!cleanSku || cleanSku.length < 2) {
        throw new Error('Enter a valid product SKU (min 2 chars).');
      }
      const res = await apiClient.post('/dairy-store/products', {
        name: name.trim(),
        sku: cleanSku,
        description: description.trim() || null,
        categoryId: categoryId || null,
        sellingPrice: priceNum,
        unit,
        packSize: packSize.trim() || null,
        openingStock: Number(openingStock || 0),
        lowStockThreshold: Number(lowThreshold || 0),
      });
      const created = res.data?.data;
      if (pickedImage && created?.id) {
        await apiClient.post(`/dairy-store/products/${encodeURIComponent(created.id)}/image`, pickedImage);
      }
      return created;
    },
    onSuccess: () => {
      invalidate();
      setFormVisible(false);
      setEditing(null);
      setPickedImage(null);
      setFeedback({ type: 'success', text: editing ? 'Product updated.' : 'Product added to Dairy Store.' });
    },
    onError: (err: any) => setFeedback({ type: 'error', text: err?.message || 'Unable to save product.' }),
  });

  const stockMutation = useMutation({
    mutationFn: async () => {
      const qtyNum = Number(stockQty);
      if (!Number.isFinite(qtyNum) || qtyNum < 0) throw new Error('Enter a non-negative stock quantity.');
      const mode = stockMode === 'SET' ? 'SET' : 'DELTA';
      const quantity = stockMode === 'SUB' ? -qtyNum : qtyNum;
      await apiClient.patch(`/dairy-store/products/${encodeURIComponent(stockTarget.id)}/stock`, {
        mode,
        quantity,
        expectedVersion: stockTarget.version,
        reason: stockReason.trim() || null,
      });
    },
    onSuccess: () => {
      invalidate();
      setStockTarget(null);
      setStockQty('');
      setStockReason('');
      setFeedback({ type: 'success', text: 'Stock updated atomically.' });
    },
    onError: (err: any) => setFeedback({ type: 'error', text: err?.message || 'Stock update failed.' }),
  });

  const priceMutation = useMutation({
    mutationFn: async () => {
      const p = Number(newPrice);
      if (!Number.isFinite(p) || p < 0) throw new Error('Enter a valid non-negative price.');
      await apiClient.patch(`/dairy-store/products/${encodeURIComponent(priceTarget.id)}/price`, {
        sellingPrice: p,
        expectedVersion: priceTarget.version,
      });
    },
    onSuccess: () => {
      invalidate();
      setPriceTarget(null);
      setFeedback({ type: 'success', text: 'Product price updated.' });
    },
    onError: (err: any) => setFeedback({ type: 'error', text: err?.message || 'Price update failed.' }),
  });

  const availabilityMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      apiClient.patch(`/dairy-store/products/${encodeURIComponent(id)}/availability`, {
        availabilityStatus: status,
      }),
    onSuccess: () => invalidate(),
    onError: (err: any) => setFeedback({ type: 'error', text: err?.message || 'Failed to update availability.' }),
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      apiClient.patch(`/dairy-store/products/${encodeURIComponent(id)}/status`, { isActive }),
    onSuccess: () => invalidate(),
    onError: (err: any) => setFeedback({ type: 'error', text: err?.message || 'Failed to update status.' }),
  });

  const createCategoryMutation = useMutation({
    mutationFn: async (rawName: string) => {
      const cleanName = rawName.trim();
      if (cleanName.length < 2 || cleanName.length > 120) {
        throw new Error('Category name must be 2–120 characters.');
      }
      const res = await apiClient.post('/dairy-store/categories', { name: cleanName });
      return res.data?.data;
    },
    onSuccess: (created: any) => {
      if (created?.id) {
        setCreatedCategories((prev) => [...prev.filter((c) => c.id !== created.id), created]);
        setCategoryId(created.id);
      }
      setNewCategoryName('');
      setCategoryError(null);
      setInlineCategoryOpen(false);
      invalidate();
    },
    onError: (err: any) => {
      setCategoryError(err?.message || 'Unable to add category.');
    },
  });

  const openAdd = () => {
    setEditing(null);
    setName('');
    setSku('');
    setDescription('');
    setCategoryId('');
    setPrice('');
    setUnit('PACK');
    setPackSize('');
    setOpeningStock('0');
    setLowThreshold('5');
    setPickedImage(null);
    setInlineCategoryOpen(false);
    setNewCategoryName('');
    setCategoryError(null);
    setFormVisible(true);
  };

  const openEdit = (p: any) => {
    setEditing(p);
    setName(p.name || '');
    setSku(p.sku || '');
    setDescription(p.description || '');
    setCategoryId(p.categoryId || '');
    setPrice(String(p.sellingPrice ?? 0));
    setUnit(p.unit || 'PACK');
    setPackSize(p.packSize || '');
    setOpeningStock(String(p.stockQuantity ?? 0));
    setLowThreshold(String(p.lowStockThreshold ?? 5));
    setPickedImage(null);
    setInlineCategoryOpen(false);
    setNewCategoryName('');
    setCategoryError(null);
    setFormVisible(true);
  };

  const serverCategories = productsQuery.data?.categories || [];
  const categories = useMemo(() => {
    const byId = new Map<string, any>();
    for (const c of serverCategories) {
      if (c?.id) byId.set(c.id, c);
    }
    for (const c of createdCategories) {
      if (c?.id && !byId.has(c.id)) byId.set(c.id, c);
    }
    return Array.from(byId.values()).sort(
      (a, b) => Number(a.sortOrder ?? 0) - Number(b.sortOrder ?? 0) || String(a.name || '').localeCompare(String(b.name || ''))
    );
  }, [serverCategories, createdCategories]);
  const formCategories = useMemo(
    () => categories.filter((c: any) => c.isActive !== false || c.id === categoryId),
    [categories, categoryId]
  );
  const products = productsQuery.data?.products || [];
  const summary = productsQuery.data?.summary || {
    totalProducts: 0,
    activeProducts: 0,
    lowStockProducts: 0,
    outOfStockProducts: 0,
  };

  const filteredCategoryChips = useMemo(
    () => [{ id: 'ALL', name: 'All' }, ...categories],
    [categories]
  );

  if (accessQuery.isLoading) {
    return (
      <View style={styles.centerWrap}>
        <ActivityIndicator size="large" color={DFARM_COLORS.forest} />
        <Text style={styles.mutedText}>Checking Dairy Store access...</Text>
      </View>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
      <View style={styles.headerRow}>
        <Pressable onPress={() => router.replace('/(staff)' as any)} style={styles.backBtn}>
          <Text style={styles.backBtnText}>← {t('shellBackHomeBtn')}</Text>
        </Pressable>
        {shopEnabled && canManage ? (
          <ClayButton title="+ Add Product" size="sm" variant="primary" onPress={openAdd} />
        ) : null}
      </View>

      <Text style={styles.pageTitle}>{t('modDairyStoreTitle')}</Text>
      <Text style={styles.mutedText}>{t('modDairyStoreDesc')}</Text>

      {feedback ? (
        <ClayCard variant="inset" style={styles.feedbackCard}>
          <Text style={feedback.type === 'error' ? styles.errorText : styles.successText}>
            {feedback.text}
          </Text>
          <Pressable onPress={() => setFeedback(null)}>
            <Text style={styles.dismissText}>Dismiss</Text>
          </Pressable>
        </ClayCard>
      ) : null}

      {/* Read-only Milk Offerings strip */}
      <ClayCard variant="raised" style={styles.card}>
        <Text style={styles.sectionTitle}>Dairy Milk Offerings (Always Available)</Text>
        <Text style={styles.smallMuted}>
          Rates and tank stock are read-only projections from approved Dairy Sales Rates.
        </Text>
        <View style={styles.milkRow}>
          {(milkOfferingsQuery.data || []).map((m: any) => (
            <View key={m.milkCategory} style={styles.milkPill}>
              <Text style={styles.milkName}>{m.displayName}</Text>
              <Text style={styles.milkMeta}>
                {m.hasActiveRate ? `₹${Number(m.ratePerLiter).toFixed(2)}/L` : 'No active rate'} ·{' '}
                {Number(m.availableStockQuantity || 0).toFixed(2)} {m.measurementUnit}
              </Text>
            </View>
          ))}
        </View>
      </ClayCard>

      {!shopEnabled ? (
        <ClayCard variant="inset" style={styles.card}>
          <ClayBadge label="Shop Disabled" variant="brass" />
          <Text style={styles.sectionTitle}>Dairy-Owned Shop Not Enabled</Text>
          <Text style={styles.mutedText}>
            {accessQuery.data?.hasOwnShop === false
              ? 'This Dairy is configured as DFarm Store Only (hasOwnShop = NO). Additional shop product management is disabled. Milk sales continue normally.'
              : `Dairy status is ${accessQuery.data?.dairyStatus || 'INACTIVE'}.`}
          </Text>
        </ClayCard>
      ) : (
        <>
          {/* KPIs */}
          <View style={styles.kpiRow}>
            <View style={styles.kpiBox}>
              <Text style={styles.kpiNum}>{summary.totalProducts}</Text>
              <Text style={styles.kpiLabel}>Total</Text>
            </View>
            <View style={styles.kpiBox}>
              <Text style={[styles.kpiNum, { color: DFARM_COLORS.forest }]}>{summary.activeProducts}</Text>
              <Text style={styles.kpiLabel}>Active</Text>
            </View>
            <View style={styles.kpiBox}>
              <Text style={[styles.kpiNum, { color: '#B45309' }]}>{summary.lowStockProducts}</Text>
              <Text style={styles.kpiLabel}>Low</Text>
            </View>
            <View style={styles.kpiBox}>
              <Text style={[styles.kpiNum, { color: DFARM_COLORS.error }]}>{summary.outOfStockProducts}</Text>
              <Text style={styles.kpiLabel}>Out</Text>
            </View>
          </View>

          <TextInput
            style={styles.searchInput}
            placeholder="Search products or SKU..."
            placeholderTextColor={DFARM_COLORS.muted}
            value={search}
            onChangeText={setSearch}
          />

          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
            {filteredCategoryChips.map((c: any) => (
              <Pressable
                key={c.id}
                onPress={() => setSelectedCategory(c.id)}
                style={[styles.chip, selectedCategory === c.id && styles.chipActive]}
              >
                <Text style={[styles.chipText, selectedCategory === c.id && styles.chipTextActive]}>
                  {c.name}
                </Text>
              </Pressable>
            ))}
          </ScrollView>

          {productsQuery.isLoading ? (
            <ActivityIndicator size="small" color={DFARM_COLORS.forest} style={{ marginVertical: 20 }} />
          ) : products.length === 0 ? (
            <ClayCard variant="inset" style={styles.card}>
              <Text style={styles.mutedText}>No Dairy Store products yet. Tap "+ Add Product" to begin.</Text>
            </ClayCard>
          ) : (
            products.map((product: any) => {
              const imgUri = resolveImageUrl(product.imageUrl);
              return (
                <ClayCard key={product.id} variant="raised" style={styles.productCard}>
                  <View style={styles.productTop}>
                    <View style={styles.thumb}>
                      {imgUri ? (
                        <Image source={{ uri: imgUri }} style={styles.thumbImg} resizeMode="cover" />
                      ) : (
                        <Text style={styles.thumbFallback}>{String(product.name || 'P').charAt(0)}</Text>
                      )}
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.productName}>{product.name}</Text>
                      <Text style={styles.smallMuted}>
                        {product.sku} · {product.categoryName || 'Uncategorized'} · v{product.version}
                      </Text>
                      <Text style={styles.priceLine}>
                        ₹{Number(product.sellingPrice).toFixed(2)} / {product.packSize ? `${product.packSize} ` : ''}
                        {product.unit}
                      </Text>
                    </View>
                    <View style={{ alignItems: 'flex-end', gap: 4 }}>
                      <ClayBadge
                        label={product.isActive ? 'Active' : 'Inactive'}
                        variant={product.isActive ? 'forest' : 'brass'}
                      />
                      {product.isOutOfStock ? (
                        <ClayBadge label="Out of Stock" variant="error" />
                      ) : product.isLowStock ? (
                        <ClayBadge label="Low Stock" variant="brass" />
                      ) : (
                        <Text style={styles.stockText}>Stock: {product.stockQuantity}</Text>
                      )}
                    </View>
                  </View>

                  {canManage ? (
                    <View style={styles.actionsRow}>
                      <Pressable style={styles.actionPill} onPress={() => openEdit(product)}>
                        <Text style={styles.actionText}>Edit</Text>
                      </Pressable>
                      <Pressable
                        style={styles.actionPill}
                        onPress={() => {
                          setPriceTarget(product);
                          setNewPrice(String(product.sellingPrice));
                        }}
                      >
                        <Text style={styles.actionText}>Price</Text>
                      </Pressable>
                      <Pressable
                        style={styles.actionPill}
                        onPress={() => {
                          setStockTarget(product);
                          setStockMode('ADD');
                          setStockQty('');
                          setStockReason('');
                        }}
                      >
                        <Text style={styles.actionText}>Stock</Text>
                      </Pressable>
                      <Pressable
                        style={styles.actionPill}
                        onPress={() => pickProductImage(product.id)}
                      >
                        <Text style={styles.actionText}>Photo</Text>
                      </Pressable>
                      <Pressable
                        style={styles.actionPill}
                        onPress={() => {
                          const nextIdx =
                            (AVAILABILITY_OPTIONS.indexOf(product.availabilityStatus) + 1) %
                            AVAILABILITY_OPTIONS.length;
                          availabilityMutation.mutate({
                            id: product.id,
                            status: AVAILABILITY_OPTIONS[nextIdx] || 'AVAILABLE',
                          });
                        }}
                      >
                        <Text style={styles.actionText}>{product.availabilityStatus}</Text>
                      </Pressable>
                      <Pressable
                        style={styles.actionPill}
                        onPress={() =>
                          statusMutation.mutate({ id: product.id, isActive: !product.isActive })
                        }
                      >
                        <Text style={styles.actionText}>{product.isActive ? 'Deactivate' : 'Activate'}</Text>
                      </Pressable>
                    </View>
                  ) : null}
                </ClayCard>
              );
            })
          )}
        </>
      )}

      {/* Add/Edit Product Modal */}
      <Modal
        visible={formVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setFormVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <ScrollView contentContainerStyle={styles.modalCard}>
            <Text style={styles.modalTitle}>{editing ? 'Edit Product' : 'Add Dairy Store Product'}</Text>

            <Text style={styles.label}>Product Name</Text>
            <TextInput style={styles.input} value={name} onChangeText={setName} placeholder="Fresh Paneer" />

            <Text style={styles.label}>SKU</Text>
            <TextInput
              style={styles.input}
              value={sku}
              editable={!editing}
              autoCapitalize="characters"
              onChangeText={setSku}
              placeholder="PANEER-200G"
            />

            {!editing ? (
              <>
                <Text style={styles.label}>Selling Price (₹)</Text>
                <TextInput
                  style={styles.input}
                  value={price}
                  onChangeText={setPrice}
                  keyboardType="decimal-pad"
                  placeholder="95.00"
                />
                <Text style={styles.label}>Opening Stock</Text>
                <TextInput
                  style={styles.input}
                  value={openingStock}
                  onChangeText={setOpeningStock}
                  keyboardType="decimal-pad"
                />
              </>
            ) : null}

            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={styles.label}>Category</Text>
              {canManage ? (
                <Pressable
                  onPress={() => {
                    setCategoryError(null);
                    setInlineCategoryOpen((v) => !v);
                  }}
                >
                  <Text style={[styles.label, { color: DFARM_COLORS.forest }]}>
                    {inlineCategoryOpen ? 'Close' : '+ New Category'}
                  </Text>
                </Pressable>
              ) : null}
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
              <Pressable
                onPress={() => setCategoryId('')}
                style={[styles.chip, categoryId === '' && styles.chipActive]}
              >
                <Text style={[styles.chipText, categoryId === '' && styles.chipTextActive]}>None</Text>
              </Pressable>
              {formCategories.map((c: any) => (
                <Pressable
                  key={c.id}
                  onPress={() => setCategoryId(c.id)}
                  style={[styles.chip, categoryId === c.id && styles.chipActive]}
                >
                  <Text style={[styles.chipText, categoryId === c.id && styles.chipTextActive]}>
                    {c.isActive === false ? `${c.name} (Inactive)` : c.name}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
            {inlineCategoryOpen ? (
              <View style={{ gap: 6, marginBottom: 4 }}>
                <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                  <TextInput
                    style={[styles.input, { flex: 1 }]}
                    value={newCategoryName}
                    onChangeText={(val) => {
                      setNewCategoryName(val);
                      if (categoryError) setCategoryError(null);
                    }}
                    placeholder="New category name (e.g., Sweets)"
                  />
                  <ClayButton
                    title={createCategoryMutation.isPending ? 'Adding...' : 'Add'}
                    size="sm"
                    variant="primary"
                    disabled={createCategoryMutation.isPending}
                    onPress={() => createCategoryMutation.mutate(newCategoryName)}
                  />
                </View>
                {categoryError ? <Text style={styles.errorText}>{categoryError}</Text> : null}
              </View>
            ) : null}

            <Text style={styles.label}>Unit</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
              {UNIT_OPTIONS.map((u) => (
                <Pressable
                  key={u}
                  onPress={() => setUnit(u)}
                  style={[styles.chip, unit === u && styles.chipActive]}
                >
                  <Text style={[styles.chipText, unit === u && styles.chipTextActive]}>{u}</Text>
                </Pressable>
              ))}
            </ScrollView>

            <Text style={styles.label}>Pack Size (Optional)</Text>
            <TextInput style={styles.input} value={packSize} onChangeText={setPackSize} placeholder="200 g" />

            <Text style={styles.label}>Low Stock Alert Threshold</Text>
            <TextInput
              style={styles.input}
              value={lowThreshold}
              onChangeText={setLowThreshold}
              keyboardType="decimal-pad"
            />

            <Text style={styles.label}>Description (Optional)</Text>
            <TextInput style={styles.input} value={description} onChangeText={setDescription} />

            <Pressable style={styles.imagePickBtn} onPress={() => pickProductImage()}>
              <Text style={styles.actionText}>
                {pickedImage ? `Selected: ${pickedImage.filename}` : 'Pick Product Photo (Optional)'}
              </Text>
            </Pressable>

            <View style={styles.modalActions}>
              <ClayButton title="Cancel" variant="secondary" size="sm" onPress={() => setFormVisible(false)} />
              <ClayButton
                title={saveMutation.isPending ? 'Saving...' : 'Save'}
                variant="primary"
                size="sm"
                onPress={() => saveMutation.mutate()}
                disabled={saveMutation.isPending}
              />
            </View>
          </ScrollView>
        </View>
      </Modal>

      {/* Price Modal */}
      <Modal
        visible={Boolean(priceTarget)}
        animationType="fade"
        transparent
        onRequestClose={() => setPriceTarget(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Update Price: {priceTarget?.name}</Text>
            <TextInput
              style={styles.input}
              value={newPrice}
              onChangeText={setNewPrice}
              keyboardType="decimal-pad"
            />
            <View style={styles.modalActions}>
              <ClayButton title="Cancel" variant="secondary" size="sm" onPress={() => setPriceTarget(null)} />
              <ClayButton
                title={priceMutation.isPending ? 'Updating...' : 'Save Price'}
                variant="primary"
                size="sm"
                onPress={() => priceMutation.mutate()}
              />
            </View>
          </View>
        </View>
      </Modal>

      {/* Stock Modal */}
      <Modal
        visible={Boolean(stockTarget)}
        animationType="fade"
        transparent
        onRequestClose={() => setStockTarget(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>
              Adjust Stock: {stockTarget?.name} (v{stockTarget?.version})
            </Text>
            <View style={styles.chipRow}>
              {(['ADD', 'SUB', 'SET'] as const).map((m) => (
                <Pressable
                  key={m}
                  onPress={() => setStockMode(m)}
                  style={[styles.chip, stockMode === m && styles.chipActive]}
                >
                  <Text style={[styles.chipText, stockMode === m && styles.chipTextActive]}>{m}</Text>
                </Pressable>
              ))}
            </View>
            <Text style={styles.label}>Quantity</Text>
            <TextInput
              style={styles.input}
              value={stockQty}
              onChangeText={setStockQty}
              keyboardType="decimal-pad"
            />
            <Text style={styles.label}>Reason</Text>
            <TextInput style={styles.input} value={stockReason} onChangeText={setStockReason} />
            <View style={styles.modalActions}>
              <ClayButton title="Cancel" variant="secondary" size="sm" onPress={() => setStockTarget(null)} />
              <ClayButton
                title={stockMutation.isPending ? 'Updating...' : 'Apply Stock'}
                variant="primary"
                size="sm"
                onPress={() => stockMutation.mutate()}
              />
            </View>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  centerWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 },
  scrollContent: { padding: 14, paddingBottom: 110, gap: 12 },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  backBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: DFARM_RADIUS.pill,
    backgroundColor: DFARM_COLORS.paper,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
  },
  backBtnText: { ...DFARM_TYPOGRAPHY.bodySm, fontWeight: '700', color: DFARM_COLORS.forest },
  pageTitle: { ...DFARM_TYPOGRAPHY.h1, color: DFARM_COLORS.ink },
  sectionTitle: { ...DFARM_TYPOGRAPHY.h3, color: DFARM_COLORS.ink },
  mutedText: { ...DFARM_TYPOGRAPHY.bodySm, color: DFARM_COLORS.muted },
  smallMuted: { ...DFARM_TYPOGRAPHY.bodySm, fontSize: 11, color: DFARM_COLORS.muted },
  card: { padding: 12, gap: 8 },
  feedbackCard: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 10 },
  errorText: { ...DFARM_TYPOGRAPHY.bodySm, color: DFARM_COLORS.error, flex: 1 },
  successText: { ...DFARM_TYPOGRAPHY.bodySm, color: DFARM_COLORS.forest, flex: 1 },
  dismissText: { ...DFARM_TYPOGRAPHY.bodySm, fontSize: 11, fontWeight: '700', color: DFARM_COLORS.ink },
  milkRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  milkPill: {
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: DFARM_RADIUS.md,
    backgroundColor: DFARM_COLORS.ivory,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
  },
  milkName: { ...DFARM_TYPOGRAPHY.bodySm, fontWeight: '800', color: DFARM_COLORS.forest },
  milkMeta: { ...DFARM_TYPOGRAPHY.bodySm, fontSize: 11, color: DFARM_COLORS.muted },
  kpiRow: { flexDirection: 'row', gap: 8 },
  kpiBox: {
    flex: 1,
    backgroundColor: DFARM_COLORS.paper,
    borderRadius: DFARM_RADIUS.md,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    paddingVertical: 10,
    alignItems: 'center',
  },
  kpiNum: { ...DFARM_TYPOGRAPHY.h2, color: DFARM_COLORS.ink },
  kpiLabel: { ...DFARM_TYPOGRAPHY.bodySm, fontSize: 11, color: DFARM_COLORS.muted },
  searchInput: {
    backgroundColor: DFARM_COLORS.paper,
    borderRadius: DFARM_RADIUS.md,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: DFARM_COLORS.ink,
  },
  chipRow: { flexDirection: 'row', gap: 8, paddingVertical: 4 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: DFARM_RADIUS.pill,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    backgroundColor: DFARM_COLORS.paper,
  },
  chipActive: { backgroundColor: DFARM_COLORS.forest, borderColor: DFARM_COLORS.forest },
  chipText: { ...DFARM_TYPOGRAPHY.bodySm, fontSize: 11, fontWeight: '700', color: DFARM_COLORS.ink },
  chipTextActive: { color: '#FFFFFF' },
  productCard: { padding: 12, gap: 10 },
  productTop: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  thumb: {
    width: 48,
    height: 48,
    borderRadius: DFARM_RADIUS.md,
    backgroundColor: DFARM_COLORS.sageSoft,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  thumbImg: { width: 48, height: 48 },
  thumbFallback: { ...DFARM_TYPOGRAPHY.h3, color: DFARM_COLORS.forest },
  productName: { ...DFARM_TYPOGRAPHY.bodyMd, fontWeight: '800', color: DFARM_COLORS.ink },
  priceLine: { ...DFARM_TYPOGRAPHY.bodySm, fontWeight: '700', color: DFARM_COLORS.forest, marginTop: 2 },
  stockText: { ...DFARM_TYPOGRAPHY.bodySm, fontSize: 11, fontWeight: '700', color: DFARM_COLORS.ink },
  actionsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  actionPill: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: DFARM_RADIUS.pill,
    backgroundColor: DFARM_COLORS.ivory,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
  },
  actionText: { ...DFARM_TYPOGRAPHY.bodySm, fontSize: 11, fontWeight: '700', color: DFARM_COLORS.forest },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(28,44,37,0.45)',
    justifyContent: 'center',
    padding: 16,
  },
  modalCard: {
    backgroundColor: DFARM_COLORS.paper,
    borderRadius: DFARM_RADIUS.lg,
    padding: 16,
    gap: 8,
  },
  modalTitle: { ...DFARM_TYPOGRAPHY.h3, color: DFARM_COLORS.ink, marginBottom: 4 },
  label: { ...DFARM_TYPOGRAPHY.bodySm, fontSize: 11, fontWeight: '700', color: DFARM_COLORS.ink },
  input: {
    backgroundColor: DFARM_COLORS.ivory,
    borderRadius: DFARM_RADIUS.md,
    borderWidth: 1,
    borderColor: DFARM_COLORS.line,
    paddingHorizontal: 10,
    paddingVertical: 8,
    color: DFARM_COLORS.ink,
  },
  imagePickBtn: {
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: DFARM_RADIUS.md,
    borderWidth: 1,
    borderColor: DFARM_COLORS.forest,
    alignItems: 'center',
    marginTop: 4,
  },
  modalActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, marginTop: 8 },
});
