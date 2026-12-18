import { Connect } from "@/Connect";

export const Header = () => (
  <header className="mast">
    <div className="wrap bar">
      <a
        className="brand"
        href="https://www.blockchainkeyvault.com/home"
        target="_blank"
        rel="noreferrer"
      >
        <svg
          aria-hidden="true"
          width="34"
          height="38"
          viewBox="0 0 34 38"
          fill="none"
        >
          <path
            fill="#bbabff"
            fillRule="evenodd"
            d="M17 1 33 10v18l-13 7.4V23a6 6 0 1 0-6 0v12.4L1 28V10L17 1Z"
          />
          <path d="M1 10 12 16a6 6 0 0 0 2 7v12.4L1 28Z" fill="#8b74e7" />
        </svg>
        Keyvault <span>Beta</span>
      </a>
      <nav aria-label="Main">
        <a
          href="https://www.blockchainkeyvault.com/docs"
          target="_blank"
          rel="noreferrer"
        >
          Guide
        </a>
        <a
          href="https://www.blockchainkeyvault.com/preview"
          target="_blank"
          rel="noreferrer"
        >
          0.5.0 preview
        </a>
        <a
          href="https://www.blockchainkeyvault.com/security"
          target="_blank"
          rel="noreferrer"
        >
          Security
        </a>
        <a
          href="https://www.blockchainkeyvault.com/faq"
          target="_blank"
          rel="noreferrer"
        >
          FAQ
        </a>
        <Connect />
      </nav>
    </div>
  </header>
);
