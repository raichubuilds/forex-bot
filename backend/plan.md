## Plan: Tenant Subscription Architecture

Bu planin amaci tenant/org seviyesinde calisan, plan varyantlarini destekleyen, trial bitince read-only moda dusen ve abonelik disi satislari da ayni commerce omurgasina baglayan bir billing yapisi kurmak.

Esas ilke: source of truth kullanici bazli eski `plans / memberships / payments` yardimcilari degil, tenant bazli yeni billing koleksiyonlari olacak. `orgs` uzerinde yalnizca hizli karar vermek icin projection alanlari tutulacak.

### 1. Ana Kararlar

- Billing sahibi kullanici degil tenant/org olacak.
- "AI'li / AI'siz / addon / top-up" farki urun veya feature duzeyinde cozulmeli.
- AI'siz plan "AI kullanamaz" demek degil; aylik dahil AI tokeni `0` olan plan demek. Tenant sonradan token top-up satin alip AI kullanabilmeli.
- Web ve mobile ayri uyelik sayilmamali. Uyelik tenant/org entitlement'i verir; web veya ileride mobil ayni entitlement'i okur.
- "1 ay / 1 yil" gibi sure ve fiyat farki plan kopyalayarak degil price variant ile cozulmeli.
- Trial ayri bir sistem olmayacak; subscription state olarak ele alinacak.
- Token top-up, addon ve one-time satislar ayni order yapisindan gececek.
- Trial'i biten veya aktif aboneligi kalmayan tenant read-only olacak; read acik, create/update/delete kapali kalacak.
- Token bakiyesi tek bir mutable alanda degil immutable ledger ile tutulacak.

### 2. Domain Sinirlari

#### Global katalog katmani

Bu katman tenant verisi tasimaz. Soru: "Ne satiyoruz?"

- `billing_products`
  - Alanlar: `code`, `name`, `kind`, `capability_scope`, `is_ai_enabled`, `is_active`, `sort_order`
  - `kind`: `subscription`, `topup`, `addon`, `one_time`
  - `capability_scope`: `core_app`, `ai`, `storage`, `support`, `bundle`
  - Not: `capability_scope` platform anlamina gelmez. `web` ve `mobile` icin ayri uyelik olusturulmayacak; ikisi de tenant entitlement'ini kullanacak.

- `billing_price_variants`
  - Alanlar: `product_id`, `code`, `billing_cycle_unit`, `billing_cycle_count`, `price`, `currency`, `is_auto_renew_supported`, `trial_days`, `included_ai_tokens`, `is_active`
  - Ayni planin aylik ve yillik fiyatlari burada cozulur.
  - AI'siz plan varyantlarinda `included_ai_tokens = 0` olur; bu tenant'in top-up ile token satin almasini engellemez.

- `billing_product_features`
  - Alanlar: `product_id`, `feature_key`, `feature_value`, `limit_type`, `limit_value`, `reset_policy`
  - AI kullanimi tamamen yasak mi, top-up satin alabilir mi, mobile var mi, limit kac gibi kararlar burada tutulur.

Not: `billing_feature_catalog` ilk fazda zorunlu degil. Once `feature_key` tabanli sade model yeterli olur.

#### Tenant billing katmani

Bu katman tenant source of truth olur. Soru: "Bu tenant ne satin aldi, ne kullanabiliyor, ne durumda?"

- `org_subscriptions`
  - Alanlar: `related_org`, `product_id`, `price_variant_id`, `status`, `started_at`, `current_period_start`, `current_period_end`, `cancel_at_period_end`, `auto_renew_enabled`, `replaced_by_subscription_id`, `change_type`, `effective_at`, `proration_amount`, `source_type`, `source_id`
  - `status`: `trialing`, `active`, `grace_period`, `expired`, `canceled`, `scheduled`
  - `change_type`: `new`, `renewal`, `upgrade`, `downgrade`, `trial`, `manual_adjustment`
  - Upgrade/downgrade icin eski subscription kapatilir veya period sonuna kadar isaretlenir; yeni subscription `replaced_by_subscription_id`, `effective_at` ve varsa `proration_amount` ile izlenir.

- `org_entitlements`
  - Alanlar: `related_org`, `feature_key`, `source_type`, `source_id`, `status`, `limit_value`, `effective_from`, `effective_until`
  - Frontend ve backend icin "tenant su an neyi kullanabilir" sorusunun net cevabi olur.

- `org_orders`
  - Alanlar: `related_org`, `order_no`, `status`, `currency`, `subtotal`, `tax_total`, `discount_total`, `grand_total`, `ordered_at`, `paid_at`

- `org_order_items`
  - Alanlar: `order_id`, `related_org`, `product_id`, `price_variant_id`, `item_type`, `quantity`, `unit_price`, `total_price`, `source_snapshot`
  - Plan, token top-up ve addon satislari ayni defterde tutulur.

- `org_payment_attempts`
  - Alanlar: `related_org`, `order_id`, `provider`, `provider_payment_id`, `provider_subscription_id`, `provider_customer_id`, `status`, `amount`, `currency`, `idempotency_key`, `raw_payload`, `paid_at`, `failed_at`

- `org_billing_profiles`
  - Alanlar: `related_org`, `provider`, `provider_customer_id`, `billing_name`, `billing_email`, `billing_phone`, `tax_id`, `billing_address`, `country`, `currency`, `default_payment_method_id`, `raw_payload`, `updated_at`
  - Birden fazla odeme yontemi, web checkout ve ileride mobil purchase akislari icin tenant'in provider/customer/fatura bilgisini tek yerde tutar.
  - Bu tablo subscription source of truth degildir; odeme/fatura profili projection ve provider eslestirme katmanidir.

- `org_usage_ledgers`
  - Alanlar: `related_org`, `bucket_type`, `entry_type`, `amount`, `expires_at`, `source_type`, `source_id`, `reference_key`, `metadata`, `created_at`
  - `entry_type`: `grant`, `consume`, `expire`, `refund`, `adjust`
  - `bucket_type`: `plan_ai_tokens`, `topup_ai_tokens`

- `org_usage_balances`
  - Alanlar: `related_org`, `bucket_type`, `available_amount`, `expires_at`, `updated_at`
  - Yalnizca projection/cache olur; source of truth degildir.

- `org_billing_events`
  - Alanlar: `related_org`, `event_type`, `subscription_id`, `order_id`, `payment_attempt_id`, `payload`, `created_at`
  - `event_type`: `trial_started`, `subscription_started`, `renewed`, `upgrade_requested`, `upgraded`, `expired`, `read_only_enabled`, `topup_purchased`

Not: `org_subscription_items` ilk fazda zorunlu degil. Ilk surumde tek aktif ana plan + siparis kalemleri genelde yeterli olur. `org_billing_profiles` ise odeme provider/customer ve fatura bilgisi karmasasini azaltmak icin ilk faza alinmali.

### 3. `orgs` Uzerindeki Projection Alanlari

`orgs` source of truth olmayacak. Ama frontend ve guard katmani hizli karar verebilsin diye su alanlar tutulacak:

- `subscription_state`
- `access_mode`
- `trial_ends_at`
- `current_subscription_id`
- `current_price_variant_id`
- `read_only_reason`

`access_mode` icin en az su durumlar yeterli olur:

- `active`
- `read_only`

Ileride gerekirse `grace_period` gibi bir projection da eklenebilir.

### 4. Enforcement Stratejisi

#### Backend

- Tum tenant-owned billing koleksiyonlari `related_org` tasimali.
- Create preset: `related_org = $CURRENT_USER.related_org.id`
- Kullanici secilebilir relation alanlari `extensions/org-relation-guard/src/index.js` icine eklenmeli.
- Ayrica yeni bir backend guard ile `orgs.access_mode === read_only` ise tenant-owned business koleksiyonlarinda write islemleri reddedilmeli.
- Read-only enforcement permission satirlariyla tek basina birakilmamali; server-side deny sart.

#### Frontend

- `PermissionRoute`, `usePermissions` ve yeni bir `useOrgAccessMode` hook'u birlikte calismali.
- Read-only tenant icin create/update/delete butonlari gizlenmeli veya disable edilmeli.
- Liste ve detay ekranlari acik kalmali.
- Billing ozetleri icin dogal ekranlar: `Profile`, `MainScreen`, gerektiginde `Orgs`.
- Web ve ileride mobile ayni `org_entitlements` ve `orgs.access_mode` bilgisini okumali. Platforma gore ayri uyelik veya ayri token bakiyesi uretilmemeli.

### 5. Token ve AI Kullanimi

- Mevcut `ai_usage_logs` tablosu operasyonel log icin faydali ama billing source of truth olmamali.
- Gercek kota ve tuketim kaydi `org_usage_ledgers` uzerinden tutulmali.
- Gerekirse `ai_usage_logs.request_id` ile `org_usage_ledgers.reference_key` veya `source_id` baglanabilir.
- Planla gelen AI tokenlari `plan_ai_tokens`, tek seferlik satin alinan tokenlar `topup_ai_tokens` bucket'inda tutulmali.
- Plan bucket'i donemsel yenilenebilir/expire olabilir; top-up bucket'i aylik yenilenme dongusune girmemeli. Top-up icin expire istenirse bu urun/price variant seviyesinde acikca belirtilmeli.
- AI'siz plan alan tenant'in `plan_ai_tokens` grant'i olusmaz veya `0` olur. Kullanici token satin aldiginda yalnizca `topup_ai_tokens` grant edilir ve AI tuketimi bu bakiyeden dusulur.

Bu ayrim onemli: usage log analitik icindir, billing ledger ise audit ve bakiye icindir.

### 6. Fazlandirma

#### Faz 1

- Global katalog koleksiyonlarini kur.
- Tenant billing koleksiyonlarini kur.
- `orgs` projection alanlarini ekle.

#### Faz 2

- Trial, active subscription, top-up ve usage ledger akisini calistir.
- Upgrade/downgrade event zincirini kur.
- Upgrade/downgrade icin effective date, proration ve eski/yeni subscription baglantisini netlestir.
- `org_billing_events` ile audit akisini netlestir.

#### Faz 3

- Backend read-only guard'i devreye al.
- Frontend `useOrgAccessMode` ve billing ozet ekranlarini bagla.
- Plan, top-up ve order gecmisi UI'larini ac.

### 7. Verification

1. Tum tenant-owned billing koleksiyonlarinda `related_org` required olmali ve create preset ile dolmali.
2. Yeni relation alanlari `org-relation-guard` tarafinda same-org ve cross-org testlerinden gecmeli; cross-org write `403` donmeli.
3. Trial'i bitmis tenant business koleksiyonlarinda write yapamamali ama read yapabilmeli.
4. Active subscription + top-up + token consume senaryosunda `org_usage_ledgers` ve `org_usage_balances` tutarli kalmali.
5. Frontendde read-only tenant icin aksiyon butonlari kapanmali ama liste ve detay ekranlari acik kalmali.
6. Upgrade ve top-up senaryosunda `org_orders`, `org_order_items`, `org_payment_attempts` ve `org_billing_events` eksiksiz audit izi birakmali.
7. Webde satin alinan uyelik mobilde, mobilde satin alinan uyelik webde ayni tenant entitlement'i ile gecerli olmali.
8. Upgrade senaryosunda eski subscription, yeni subscription, proration tutari ve effective date geriye donuk izlenebilir olmali.
9. AI'siz plan + sonradan token top-up senaryosunda AI kullanimi `topup_ai_tokens` bakiyesinden calismali.

### 8. Bu Planin Ozel Olarak Reddettigi Seyler

- User-centric `memberships.tokens` gibi tek alanli eski yapiyi yeni source of truth yapmak
- Planin aylik/yillik surumleri icin ayri plan kaydi acmak
- Token top-up icin siparis yapisindan bagimsiz ikinci bir satis sistemi kurmak
- Read-only enforcement'i yalnizca UI tarafina birakmak
- Web ve mobile icin ayri uyelik/bakiye/plan source of truth olusturmak

### 9. Son Not

Bu planin omurgasi dogru yaklasimdir: tenant-owned billing + projection `orgs` + immutable usage ledger.

Ilk implementation turunda en mantikli minimum paket su olur:

1. `billing_products`
2. `billing_price_variants`
3. `org_subscriptions`
4. `org_orders`
5. `org_order_items`
6. `org_payment_attempts`
7. `org_billing_profiles`
8. `org_usage_ledgers`
9. `org_usage_balances`
10. `org_billing_events`
11. `orgs` projection alanlari

Boyle baslarsan hem trial hem plan hem top-up hem de read-only akisini tek mimaride tutarli sekilde yonetebilirsin.
