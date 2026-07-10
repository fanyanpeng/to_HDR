# Lumora HDR

一个零依赖、浏览器本地运行的 SDR 照片 HDR 重建工具。

## 能做什么

- 导入浏览器可解码的 JPG、PNG、WebP、AVIF 等照片；
- 生成亮度感知的对数增益图，扩展高光并保护中间调；
- 导出可移植的自适应 HDR ZIP 包：其中的原始 SDR 文件以原字节保存；
- 导出线性 `Radiance .hdr`（RGBE）和 `OpenEXR .exr`（32-bit float）用于专业 HDR 工作流；
- 不上传用户图片，也不需要账号。

## 重要说明

一张 SDR 照片不含相机在拍摄时截断的真实场景亮度数据，因此不可能无损恢复未记录的 HDR 细节。Lumora 的“无损”承诺指的是：自适应 HDR ZIP 中的 SDR 基底为源文件原字节，任何 SDR 设备都可继续显示完全相同的原图；HDR 层则是可调、可导出的高光重建数据。

## 本地运行

```bash
npm run dev
```

访问 <http://127.0.0.1:4173>。生产构建使用 `npm run build`，产物位于 `dist/`。

## 部署

推送至 `main` 后，GitHub Actions 会构建并部署到 GitHub Pages。部署前会执行 `npm run verify`，覆盖 Radiance HDR、OpenEXR 编码和构建产物的结构校验。首次部署后请在仓库 **Settings → Pages** 中将 Source 设为 **GitHub Actions**。
