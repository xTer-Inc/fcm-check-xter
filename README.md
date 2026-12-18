# FCM xTer — Cloud Device & OTA Web Console

Static web dashboard for **`fcm-check-xter`** matching the `FCM xTer v1.2.22` Android app's iOS Liquid Glass aesthetic, powered by Firebase Web SDK v10 (Google-only Auth & Cloud Firestore) and deployable directly to GitHub Pages with zero backend server.

## Features
- **Liquid Glass UI & Assets**: Uses `ic_launcher.png` (rounded squircle in header + dynamic squircle browser tab `favicon.png`) and `qr_bank.png` (VietQR support modal/card).
- **Real-time Update Banner**: Listens to `app_config/update` via `onSnapshot` and displays a dismissible update notification banner with `"Tải APK mới nhất"` and `"Bắt buộc cập nhật"` indicator.
- **Google-Only Auth & Role-Based Access**:
  - **User**: Views own synced device(s), update banner, APK download, and support QR.
  - **Admin** (`admins/{email}`): Views all devices, DevCheck hardware specs modal, Ban / Delete / Approve (`access_control/{deviceId}`), and Remote Force Update (`app_config/update`).
  - **Owner** (`trannguyen200829@gmail.com`): Full Admin privileges plus Admin Manager (`admins/{email}`).

## Deployment to GitHub Pages
1. Push this repository to `main` on GitHub (`fcm-check-xter`).
2. In GitHub Repository Settings → **Pages**, set Source to **GitHub Actions**.
3. The included `.github/workflows/deploy.yml` workflow automatically publishes the site on every push to `main`.
4. Add your GitHub Pages domain (`<username>.github.io`) to **Firebase Console → Authentication → Settings → Authorized domains**.
