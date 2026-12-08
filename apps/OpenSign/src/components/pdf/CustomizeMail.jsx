import { useState } from "react";
import ModalUi from "../../primitives/ModalUi";
import {
  contractDocument,
  sendEmailToSigners
} from "../../constant/Utils";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import SendEmailVerification from "./SendEmailVerification";

const statusMap = {
  success: "success",
  "quota-reached": "quotareached",
};
function CustomizeMail(props) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [isLoader, setIsLoader] = useState(false);
  const [needsVerification, setNeedsVerification] = useState(false);
  const [isEmailVerified, setIsEmailVerified] = useState(false);

  const handleCloseSendmailModal = () => {
    if (props?.handleClose) {
      props?.handleClose();
      return;
    }
    props?.setIsMailModal(false);
    navigate("/report/1MwEuxLEkF");
  };

  const handleEmailSendToSigners = async () => {
    setIsLoader(true);
    try {
      const documentData = await contractDocument(props?.documentId);
      if (documentData && documentData?.length > 0) {
        documentData[0].IsSendMail = true;
        documentData[0].SendMail = true;
        props?.setDocumentDetails && props?.setDocumentDetails(documentData[0]);
        if (
          documentData?.[0]?.SendinOrder &&
          documentData?.[0]?.SendinOrder === true
        ) {
          const ownerEmail = documentData[0].ExtUserPtr.Email;
          const ownerDetails = documentData[0].Signers.find(
            (x) => x.Email === ownerEmail
          );
          props?.setCurrUserId && props?.setCurrUserId(ownerDetails?.objectId);
        }
        //function is used to send email to signers for sign the document
        const mailRes = await sendEmailToSigners(
          documentData,
          props?.signerList
        );
        if (mailRes?.status === "email-not-verified") {
          setNeedsVerification(true);
          setIsEmailVerified(false);
          return;
        }
        props?.setIsMailModal(false);
        props?.setIsSend(true);
        props?.setMailStatus(statusMap[mailRes?.status] ?? "failed");
      } else {
        alert(t("something-went-wrong-mssg"));
      }
    } catch (error) {
      console.error("Error sending document emails:", error);
      alert(error.message || t("something-went-wrong-mssg"));
    } finally {
      setIsLoader(false);
    }
  };

  return (
    <>
      <ModalUi
        isOpen={props?.isMailModal}
        title={t("send-mail")}
        isLoader={isLoader}
        handleClose={() => {
          if (!isLoader) handleCloseSendmailModal();
        }}
      >
        <div className="max-h-96 overflow-y-scroll scroll-hide p-[20px] text-base-content">
          {needsVerification ? (
            <SendEmailVerification
              onVerified={() => {
                setNeedsVerification(false);
                setIsEmailVerified(true);
              }}
            />
          ) : (
            <>
              {isEmailVerified && (
                <p role="status" className="mb-2">
                  {t("Email-verified-alert-1")}
                </p>
              )}
              <p className="mb-2">{t("placeholder-alert-3")}</p>
              <button
                onClick={() => handleEmailSendToSigners()}
                disabled={isLoader}
                className="op-btn op-btn-primary font-[500] text-sm shadow"
              >
                Enviar por e-mail
              </button>

              <div className="flex justify-center items-center mt-3">
                <span className="h-[1px] w-[20%] bg-[#ccc]"></span>
                <span className="ml-[5px] mr-[5px]">{t("or")}</span>
                <span className="h-[1px] w-[20%] bg-[#ccc]"></span>
              </div>
              <div className="my-3">{props?.handleShareList()}</div>
              <p id="copyUrl" ref={props?.copyUrlRef} className="hidden"></p>
            </>
          )}
        </div>
      </ModalUi>
    </>
  );
}

export default CustomizeMail;
