export const Footer = () => (
  <footer>
    <div className="wrap foot">
      <span>© {new Date().getFullYear()} Keyvault</span>
      <a
        href="https://www.blockchainkeyvault.com/docs"
        target="_blank"
        rel="noreferrer"
      >
        Guide
      </a>
      <a
        href="https://github.com/lousydropout/keyvault"
        target="_blank"
        rel="noreferrer"
      >
        GitHub
      </a>
      <a
        href="https://github.com/lousydropout/keyvault/blob/main/PRIVACY.md"
        target="_blank"
        rel="noreferrer"
      >
        Privacy
      </a>
      <a
        href="https://www.blockchainkeyvault.com/terms"
        target="_blank"
        rel="noreferrer"
      >
        Terms
      </a>
    </div>
  </footer>
);
