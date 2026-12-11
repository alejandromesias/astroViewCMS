import { describe, expect, it } from 'vitest';
import { en } from './en.ts';

describe('en', () => {
  it('has the texts of the image and reference widgets, exactly', () => {
    expect(en.clearImage).toBe('Clear image');
    expect(en.uploadingImage).toBe('Uploading the image…');
    expect(en.imageFileMissing).toBe('file not found');
    expect(en.imageUploadFailed('too big')).toBe(
      'The image was not uploaded: too big',
    );
    expect(en.choicesFailed('gone')).toBe(
      'The choices could not be loaded: gone',
    );
  });

  it('has the text of the form and the field notes, exactly', () => {
    expect(en.editingDocument('blog/a')).toBe('Editing blog/a');
    expect(en.noDocumentOpen).toBe(
      'Choose a document in the list to edit it here.',
    );
    expect(en.documentFailed('gone')).toBe('Could not open the document: gone');
    expect(en.readOnlyCollection).toBe(
      'This collection is read-only: its documents are shown, and cannot be changed here.',
    );
    expect(en.readOnlyFormat).toBe(
      'The editor does not write this file format, so the document cannot be changed here.',
    );
    expect(en.appliesAfterRebuild).toBe('Applies after the site is rebuilt.');
    expect(en.bodyPreviewAfterSave).toBe('The body is previewed after a save.');
    expect(en.valueMismatch).toBe(
      'This value does not fit the field its schema describes, so it is edited as JSON.',
    );
    expect(en.requiredField).toBe('This field is required.');
    expect(en.requiredMark).toBe('required');
    expect(en.invalidJson('Unexpected end')).toBe(
      'Not valid JSON: Unexpected end',
    );
    expect(en.otherFields).toBe('Other fields');
    expect(en.yes).toBe('Yes');
    expect(en.no).toBe('No');
    expect(en.documentUnreadable('bad')).toBe(
      'This file could not be read: bad',
    );
    expect(en.refusedKey).toBe(
      'The editor cannot write this key, so this field is read-only.',
    );
    expect(en.clearChoice).toBe('None');
    expect(en.lastValidVersion).toBe(
      'Showing the last valid version: the draft does not fit its schema. The fields that do not fit are marked.',
    );
    expect(en.thumbnailOf('/images/a.png')).toBe('Thumbnail of /images/a.png');
  });

  it('has the text of every plain key, exactly', () => {
    expect(en.savePublishLabel).toBe('Save and publish');
    expect(en.save).toBe('Save');
    expect(en.publish).toBe('Publish');
    expect(en.changesetHeading).toBe('Saved changes');
    expect(en.keepMine).toBe('Keep mine');
    expect(en.discardMine).toBe('Discard mine');
    expect(en.draftChanged).toBe(
      'This document changed since you started this draft.',
    );
    expect(en.appTitle).toBe('Editor');
    expect(en.previewTitle).toBe('Site preview');
    expect(en.documentsHeading).toBe('Documents on this page');
    expect(en.noDocuments).toBe('This page reads no documents.');
    expect(en.frameWaiting).toBe(
      'The preview opens when the preview node is ready.',
    );
    expect(en.nodeStopped).toBe('The preview node is stopped.');
    expect(en.nodeStarting).toBe('The preview node is starting.');
    expect(en.nodeRestarting).toBe('The preview node is restarting.');
    expect(en.previewUnanswered).toBe(
      'The preview did not answer. This browser probably blocks the preview cookie: use a Chromium-based browser (Chrome, Edge, Brave). If you already do, press Reload preview.',
    );
    expect(en.reloadPreview).toBe('Reload preview');
    expect(en.notCmsOrigin).toBe(
      'Open the editor on origins.cms. This address is another origin, where the preview and saving do not work.',
    );
    expect(en.previewMismatch).toBe(
      'The preview bundle speaks another protocol version: rebuild the site, or update the editor.',
    );
    expect(en.renderTimeout).toBe(
      'The render ran too long and was stopped. Reload the preview to try again.',
    );
    expect(en.neverSynced).toBe('Not synced yet');
    expect(en.buildStates).toStrictEqual({
      off: 'Builds are off',
      idle: 'No build running',
      building: 'Building the site',
    });
    expect(en.isolationModes).toStrictEqual({
      fresh: 'fresh',
      shared: 'shared',
      'auto (checking)': 'auto, checking',
    });
  });

  it('builds the texts with a name, a number or a line, exactly', () => {
    expect(en.nodeFailed('boom')).toBe('The preview node failed: boom');
    expect(en.pageReady('/blog')).toBe('Page ready: /blog');
    expect(en.rendered('/blog', 12)).toBe('Rendered /blog in 12 ms');
    expect(en.rendered('/blog', 1234)).toBe('Rendered /blog in 1,234 ms');
    expect(en.renderFailed('/blog', 'bad')).toBe('Could not render /blog: bad');
    expect(en.renderWorkerFailed('x is not a function')).toBe(
      "The site's code did not load: x is not a function",
    );
    expect(en.requestFailed('offline')).toBe(
      'Could not reach the server: offline',
    );
    expect(en.buildFailed('Error: x')).toBe('Build failed: Error: x');
    expect(en.synced('10:05:09')).toBe('Synced at 10:05:09');
    expect(en.syncFailed('git fetch failed')).toBe(
      'Sync failed: git fetch failed',
    );
    expect(en.isolation('fresh')).toBe('Preview mode: fresh');
  });

  it('says the number of saved changes, with the singular for one', () => {
    expect(en.savedChanges(0)).toBe('No saved changes');
    expect(en.savedChanges(1)).toBe('1 saved change');
    expect(en.savedChanges(2)).toBe('2 saved changes');
    expect(en.savedChanges(1000)).toBe('1,000 saved changes');
  });
});
