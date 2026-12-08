import axios from 'axios';
import { cloudServerUrl, serverAppId } from '../../Utils.js';

export default async function GetTemplate(request) {
  const serverUrl = cloudServerUrl; //process.env.SERVER_URL;
  const templateId = request.params.templateId;
  const sessiontoken = request.headers?.sessiontoken;
  try {
    let userEmail;
    if (sessiontoken) {
      const userRes = await axios.get(serverUrl + '/users/me', {
        headers: {
          'X-Parse-Application-Id': serverAppId,
          'X-Parse-Session-Token': sessiontoken,
        },
      });
      userEmail = userRes.data && userRes.data.email;
    }
    if (templateId && userEmail) {
      try {
        let template;
        const extUserQuery = new Parse.Query('contracts_Users');
        extUserQuery.equalTo('Email', userEmail);
        extUserQuery.include('TeamIds');
        const extUser = await extUserQuery.first({ useMasterKey: true });
        if (extUser) {
          const _extUser = JSON.parse(JSON.stringify(extUser));
          // Só quem criou ou com quem foi compartilhado.
          const teamsArr = (_extUser.TeamIds || []).flatMap(x => x.Ancestors || []);
          const eu = { __type: 'Pointer', className: 'contracts_Users', objectId: extUser.id };
          const formas = [
            new Parse.Query('contracts_Template').equalTo('ExtUserPtr', eu),
            new Parse.Query('contracts_Template').equalTo('SharedWithUsers', eu),
          ];
          if (teamsArr.length) {
            formas.push(new Parse.Query('contracts_Template').containedIn('SharedWith', teamsArr));
          }
          template = Parse.Query.or(...formas);
          template.equalTo('objectId', templateId);
          template.notEqualTo('IsArchive', true);
          template.include('ExtUserPtr');
          template.include('Signers');
          template.include('CreatedBy');
          template.include('ExtUserPtr.TenantId');
          template.include('Placeholders.signerPtr');
          template.include('Bcc');
          template.include('Cc');
        }
        const res = await template?.first({ useMasterKey: true });
        if (res) {
          const templateRes = JSON.parse(JSON.stringify(res));
          delete templateRes?.ExtUserPtr?.TenantId?.FileAdapters;
          delete templateRes?.ExtUserPtr?.TenantId?.PfxFile;
          return templateRes;
        } else {
          return { error: "template deleted or you don't have access." };
        }
      } catch (err) {
        console.log('err', err);
        return err;
      }
    } else {
      return { error: "template deleted or you don't have access." };
    }
  } catch (err) {
    console.log('err', err);
    if (err?.response?.data?.code === 209 || err.code == 209) {
      return { error: 'Invalid session token' };
    } else {
      return { error: "template deleted or you don't have access." };
    }
  }
}
