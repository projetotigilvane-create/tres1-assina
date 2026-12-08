import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  getBase64FromUrl,
  handleDownloadCertificate,
  handleDownloadPdf,
  handleToPrint,
} from "../constant/Utils";
import ModalUi from "../primitives/ModalUi";
import Loader from "../primitives/Loader";
import DownloadPdfZip from "../primitives/DownloadPdfZip";
import Festa from "../tres1/Festa";
import "../tres1/tres1.css";

const DocSuccessPage = () => {
  const { t } = useTranslation();
  const signed = window.location?.search?.includes("docid");
  const sent = window.location?.search?.includes("message");
  const [isDownloading, setIsDownloading] = useState(false);
  const [isDownloadModal, setIsDownloadModal] = useState(false);
  const [pdfDetails, setPdfDetails] = useState([]);
  const [pdfBase64Url, setPdfBase64Url] = useState("");

  useEffect(() => {
    initialsetup();
  }, []);

  const initialsetup = async () => {
    const search = window.location.search.split("?")[1];
    if (search) {
      const urlParams = new URLSearchParams(search);
      const docId = urlParams.get("docid");
      const docUrl = urlParams.get("docurl");
      const certificate = urlParams.get("certificate");
      const completed = urlParams?.get("completed") || false;
      const details = {
        objectId: docId,
        SignedUrl: docUrl,
        CertificateUrl: certificate,
        IsCompleted: completed,
      };
      setPdfDetails([details]);
      const base64Pdf = await getBase64FromUrl(docUrl);
      if (base64Pdf) {
        setPdfBase64Url(base64Pdf);
      }
    }
  };

  const handleDownload = () => {
    if (
      pdfDetails?.[0]?.IsCompleted
    ) {
      setIsDownloadModal(true);
    } else {
      handleDownloadPdf(pdfDetails, setIsDownloading, pdfBase64Url);
    }
  };

  const completo = pdfDetails?.[0]?.IsCompleted;
  return (
    <>
      {(sent || signed) && <Festa />}
      {sent ? (
        <main className="t1-sucesso">
          <div>
            <img src="/marca/raposa-acenando.webp" alt="Tres1" width="480" height="491" />
            <h1>{t("doc-sent")}</h1>
          </div>
        </main>
      ) : signed ? (
        <>
          <main className="t1-sucesso">
            <div>
              <img src="/marca/raposa-acenando.webp" alt="Tres1" width="480" height="491" />
              <h1>
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <circle cx="12" cy="12" r="12" />
                  <path d="M6.5 12.5l3.7 3.7 7.3-8" />
                </svg>
                {completo
                  ? t("document-has-been-signed")
                  : t("document-has-been-signed-by-you")}
              </h1>
              {completo && <p>{t("participant-completed-signing")}</p>}
              <p>{t("you-will-receive-email-shortly")}</p>
              <button type="button" className="t1-botao" onClick={handleDownload}>
                {t("download")}
              </button>
              <div className="t1-acoes">
                {completo && (
                  <button
                    type="button"
                    className="t1-link"
                    onClick={() => handleDownloadCertificate(pdfDetails, setIsDownloading)}
                  >
                    {t("certificate")}
                  </button>
                )}
                <button
                  type="button"
                  className="t1-link"
                  onClick={(e) => handleToPrint(e, setIsDownloading, pdfDetails)}
                >
                  {t("print")}
                </button>
              </div>
            </div>
          </main>
          {isDownloading === "pdf" && (
            <div className="fixed z-[1000] inset-0 flex justify-center items-center bg-black bg-opacity-30">
              <Loader />
            </div>
          )}
          <ModalUi
            isOpen={
              isDownloading === "certificate" ||
              isDownloading === "certificate_err"
            }
            title={
              isDownloading === "certificate" ||
              isDownloading === "certificate_err"
                ? t("generating-certificate")
                : t("pdf-download")
            }
            handleClose={() => setIsDownloading("")}
          >
            <div className="p-3 md:p-5 text-sm md:text-base text-center text-base-content">
              {isDownloading === "certificate" ? (
                <p>{t("generate-certificate-alert")}</p>
              ) : (
                <p>{t("generate-certificate-err")}</p>
              )}
            </div>
          </ModalUi>
          <DownloadPdfZip
            setIsDownloadModal={setIsDownloadModal}
            isDownloadModal={isDownloadModal}
            pdfDetails={pdfDetails}
            isDocId={true}
            pdfBase64={pdfBase64Url}
          />
        </>
      ) : (
        <></>
      )}
    </>
  );
};

export default DocSuccessPage;
