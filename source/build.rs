fn main() {
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows") {
        #[cfg(windows)]
        {
            let mut res = winresource::WindowsResource::new();
            if std::path::Path::new("assets/logo.ico").exists() {
                res.set_icon("assets/logo.ico");
            }
            res.set("FileDescription", "Framix - Studio Gambar & Media");
            res.set("ProductName", "Framix");
            res.set("CompanyName", "Rafa");
            res.set("LegalCopyright", "Copyright © 2026 Rafa");
            res.set("OriginalFilename", "framix.exe");
            if let Err(e) = res.compile() {
                println!("cargo:warning=Gagal menyematkan resource exe: {e}");
            }
        }
    }
}
