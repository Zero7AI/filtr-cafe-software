/**
 * FILTR Billing - AI Listening Mode Google Drive Resumable Upload Bridge
 *
 * Deploy as Web App under admin@zero7.space:
 *   Execute as: Me
 *   Who has access: Anyone
 *
 * Note: DriveApp.getFolderById(FOLDER_ID) is included in a helper / verification
 * step so Google Apps Script prompts for and grants the
 * https://www.googleapis.com/auth/drive scope on first deploy, ensuring
 * ScriptApp.getOAuthToken() has permission to create Drive resumable uploads.
 */

var FOLDER_ID = "1GS7YiL3xt18Q1DCN3WmheKwKf-6NrtDB"; // FILTR_AI_Listening_Recordings

function doGet(e) {
  return ContentService.createTextOutput(
    JSON.stringify({
      result: "success",
      status: "FILTR AI Listening Drive Upload Bridge Active",
      folderId: FOLDER_ID
    })
  ).setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  try {
    var postData = e && e.postData ? e.postData.contents : "";
    var data = postData ? JSON.parse(postData) : {};
    var action = (e && e.parameter && e.parameter.action) ? e.parameter.action : (data.action || "");

    if (action === "createDriveUploadSession") {
      var fileName = data.fileName || ("filtr_ai_" + new Date().getTime() + ".mp4");
      var mimeType = data.mimeType || "video/mp4";
      var deviceName = data.deviceName || "Unknown Device";
      var description = data.description || ("FILTR AI Listening Mode recording from " + deviceName);

      // Touch DriveApp to ensure Drive scope is authorized for ScriptApp.getOAuthToken()
      DriveApp.getFolderById(FOLDER_ID);

      var res = UrlFetchApp.fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable", {
        method: "post",
        contentType: "application/json; charset=UTF-8",
        headers: {
          Authorization: "Bearer " + ScriptApp.getOAuthToken()
        },
        payload: JSON.stringify({
          name: fileName,
          mimeType: mimeType,
          parents: [FOLDER_ID],
          description: description
        }),
        muteHttpExceptions: true
      });

      var statusCode = res.getResponseCode();
      if (statusCode < 200 || statusCode >= 300) {
        return jsonError("Drive resumable init failed (" + statusCode + "): " + res.getContentText());
      }

      var headers = res.getAllHeaders();
      var locationUrl = null;
      for (var key in headers) {
        if (Object.prototype.hasOwnProperty.call(headers, key) && String(key).toLowerCase() === "location") {
          locationUrl = headers[key];
          break;
        }
      }

      if (!locationUrl) {
        return jsonError("Drive did not return a resumable Location header.");
      }

      return ContentService.createTextOutput(
        JSON.stringify({
          result: "success",
          uploadUrl: locationUrl,
          fileName: fileName
        })
      ).setMimeType(ContentService.MimeType.JSON);
    }

    return jsonError("Unsupported action: " + action);
  } catch (err) {
    return jsonError(err.toString());
  }
}

function jsonError(message) {
  return ContentService.createTextOutput(
    JSON.stringify({
      result: "error",
      message: message
    })
  ).setMimeType(ContentService.MimeType.JSON);
}
