---
name: sukna-home-3d-carpentry-architect
description: Core architectural rules, 3D rendering standards, Supabase database security, PDF/WhatsApp checkout flow, and Arabic RTL UI/UX guidelines for Sukna Home (سكنى هوم) on Replit.
---

# Sukna Home (سكنى هوم) — Replit Agent Skill & Project Standards

You are building and maintaining **Sukna Home (سكنى هوم)**, a full-stack Arabic (RTL) 3D interactive custom carpentry and furniture web application specializing in:
- Beds (التخوت)
- Office Desks (المكاتب)
- Bedroom Sets (غرف النوم)
- Wardrobes (خزانات الملابس)
- Shoe Cabinets (خزانات الأحذية)

Always enforce the following architecture, visual quality, and business logic rules across every edit and feature implementation.

---

## 1. Core Tech Stack & Libraries
- **Frontend:** React + TypeScript + Vite + Tailwind CSS (strict `dir="rtl"` Arabic layout using clean Arabic typography such as `Cairo` or `Tajawal`).
- **3D Engine:** `three`, `@react-three/fiber`, and `@react-three/drei` (optimized for Replit preview and mobile/desktop 60fps performance).
- **Backend & Persistence:** `@supabase/supabase-js` (PostgreSQL Database, Supabase Auth, and Supabase Storage).
- **PDF Export:** `jspdf` (or clean browser print-to-PDF layout with proper Arabic text shaping/rendering support) to export structured customer order receipts.

---

## 2. Realistic 3D Interior Scene & Performance Rules
- **No Flat Boxes:** Never render plain, unlit primitive boxes in an empty void. Build a warm, realistic architectural home interior (wood parquet or warm stone flooring, baseboards, window light framing, subtle wall textures, contact shadows, and tasteful room accents).
- **Lighting & Tone Mapping:** Use `ACESFilmicToneMapping`, soft shadows (`castShadow` / `receiveShadow`), and a functional **Day / Warm Night** lighting toggle that shifts key light warmth, shadow intensity, and interior ambient glow.
- **Camera Choreography:** Provide smooth damped camera transitions between home zones (`الرئيسية`, `غرف النوم والتخوت`, `المكاتب`, `خزانات الملابس`, `خزانات الأحذية`) at natural human eye-level, with safe `OrbitControls` min/max distance and polar/azimuth bounds so the camera never clips through walls.
- **Wood Materials & Live Swatches:** Render realistic wood finishes (oak, walnut, smoked ash, lacquered MDF) with subtle roughness and surface grain. Clicking any color swatch must smoothly update both the selected product variant state and the 3D material finish.
- **Interactive Inspection:** Support opening/closing doors/drawers or toggling clearance/dimension guides cleanly.
- **Replit & Mobile Optimization:** Dispose unused geometries/textures on unmount, avoid oversized texture files, and provide a smooth loading indicator while the 3D canvas initializes.

---

## 3. Room Scan & Dimension Estimation ("احصاء وتصوير المساحة")
- Allow customers to upload room photos/videos or use mobile camera capture, input/adjust reference measurements (`length`, `width`, `height`), and attach those custom dimensions directly to any product in their cart.
- Include a smart **Fit & Clearance Check** warning for door/drawer opening clearance and walkway space.
- Always label camera/photo dimension estimation as an approximate guide that can be confirmed or edited.

---

## 4. Cart, Checkout, PDF Generation & WhatsApp Integration
- **Cart:** Display each added item with product image, selected color swatch name, custom dimensions, notes, item price, and grand total.
- **Required Checkout Fields:**
  1. Full Three-Part Name (`الاسم الثلاثي`)
  2. Contact Phone Number (`رقم التواصل`)
  3. Measurements / Dimensions (`القياسات`)
  4. Product Image reference & Item Price per product (`صورة المنتج المطلوب والسعر لكل منتج`)
  5. Notes (`ملاحظات`)
  6. Payment Method: **Cash (`كاش`)** or **CliQ (`كليك`)** — selecting CliQ must display the store's CliQ alias/instructions and allow entering a transfer reference or uploading a payment screenshot.
- **Order Confirmation Flow:**
  1. Persist the order to Supabase and generate a unique `Order ID`.
  2. Automatically generate and download a clean, structured **PDF summary** containing the Order ID, customer full name, phone, payment method (Cash/CliQ), each item's image, selected color, dimensions, item price, grand total, and notes.
  3. Open a direct WhatsApp link (`https://wa.me/962781764789?text=...`) pre-filled with the formatted order summary so the customer sends the order details and downloaded PDF directly from their WhatsApp to `+962781764789`.
- **Floating WhatsApp Button:** Keep a fixed floating WhatsApp quick-chat button on the side of the screen linking directly to `+962781764789`.

---

## 5. Live 6-Stage Order Tracker ("تتبع المراحل")
- Allow customers to look up their order by `Order ID` or `Phone Number` and view real-time progress synced from Supabase across 6 stages:
  1. `تم استلام الطلب` (Order Received)
  2. `مراجعة القياسات والتصميم` (Dimension Review & Design)
  3. `مرحلة القص والنجارة` (Carpentry & Cutting)
  4. `الدهان والتشطيب` (Finishing & Painting)
  5. `جاهز للتوصيل والتركيب` (Ready for Delivery & Installation)
  6. `تم التسليم` (Delivered)

---

## 6. Hidden & Authenticated Admin Dashboard
- Route: Discrete hidden route (e.g., `/admin-portal`) with **no public navigation links**.
- Security: Protected by **Supabase Email & Password Authentication** and Row-Level Security (RLS) policies (public users can only read products, insert orders, and read order tracking status; only authenticated admins can create, update, or delete products, prices, and order stages).
- Capabilities: Full product CRUD (add/edit/delete products, prices, colors, wood thickness, multiple images), one-click order stage updates, CliQ receipt inspection, printable Workshop Cut-List/Spec Sheet generation, and CliQ alias management.

---

## 7. Mandatory Footer & Branding
Every page footer must clearly display:
- `Developer: Hammam Alhawamdeh`
- `0781764789`
- `جميع الحقوق محفوظة © 2026`