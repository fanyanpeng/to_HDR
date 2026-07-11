# to_hdr

在浏览器本地把普通照片编辑并导出为单文件 Ultra HDR JPEG。

## 功能

- Lightroom 风格的曝光、高光、阴影、黑白色阶和色彩调节
- HDR sRGB (Rec. 709) 与 HDR P3 输出选项
- 基于上游 `libultrahdr` WebAssembly 的 Gain Map 编码
- 同时写入 Ultra HDR 与 ISO 21496-1 兼容元数据
- 导出前自动验证主图、Gain Map 和 HDR 元数据
- 照片仅在浏览器本地处理，不上传服务器

## 本地运行

```bash
npm ci
npm run dev
```

打开 `http://localhost:3000`。

## 构建

```bash
npm run build
```

推送到 `main` 后，GitHub Actions 会自动构建并发布到 GitHub Pages。

## 技术

Next.js、React、WebAssembly、Google `libultrahdr`。
