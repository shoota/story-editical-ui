import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { reactWritesProperties, refusedHostProp } from '../src/preview/design/host-props.ts';

// The prop names a custom element's host may be given (the browser's `HTMLElement` is not in node,
// so a class with the same shape stands for it; flow 32-wc-hostile.js does it in a browser).

class Node0 {
  appendChild() {}
  get textContent() {
    return '';
  }
}
class Element0 extends Node0 {
  hasAttribute() {}
  getAttribute() {}
  closest() {}
  remove() {}
  get attributes() {
    return [];
  }
  get id() {
    return '';
  }
  get className() {
    return '';
  }
  get ariaLabel() {
    return '';
  }
}
class HTMLElement0 extends Element0 {
  get hidden() {
    return false;
  }
  get tabIndex() {
    return 0;
  }
  get outerText() {
    return '';
  }
  get onclick() {
    return null;
  }
  get onfocus() {
    return null;
  }
  get dataset() {
    return {};
  }
}
const proto = HTMLElement0.prototype;

describe('the prop names a custom element may be given', () => {
  test('a name that the element has as a method, or as a property that is not for setting, is refused', () => {
    for (const name of [
      'hasAttribute',
      'getAttribute',
      'closest',
      'remove',
      'appendChild',
      'attributes',
      'outerText',
      'dataset',
      'onclick',
      'textContent',
      'toString',
      'hasOwnProperty',
      'constructor',
    ]) {
      assert.equal(refusedHostProp([name], proto), name);
    }
  });

  test('an event handler is refused under any case, since the browser lower-cases an attribute', () => {
    for (const name of ['Onclick', 'ONCLICK', 'oNfocus', 'ONFOCUS']) {
      assert.equal(refusedHostProp([name], proto), name);
    }
    // a name that only starts with "on" is not an event handler
    for (const name of ['onboarding', 'Online', 'ongoing', 'on', 'ON']) {
      assert.equal(refusedHostProp([name], proto), undefined, name);
    }
  });

  test('a name that differs from a member only in case is an attribute, which is harmless', () => {
    // React sets a property only for a name the element has, in the case it has it
    for (const name of ['Remove', 'HASATTRIBUTE', 'Closest', 'ID', 'Dataset']) {
      assert.equal(refusedHostProp([name], proto), undefined, name);
    }
  });

  test('the first name that is refused is the one named', () => {
    assert.equal(refusedHostProp(['heading', 'remove', 'closest'], proto), 'remove');
  });

  test('the names an element is meant to be given are let through', () => {
    for (const name of ['id', 'className', 'hidden', 'tabIndex']) {
      assert.equal(refusedHostProp([name], proto), undefined, name);
    }
  });

  test("a prop that is the element's own is let through, and so is no prop", () => {
    assert.equal(refusedHostProp(['items', 'heading', 'tone', 'open', 'value'], proto), undefined);
    assert.equal(refusedHostProp([], proto), undefined);
  });

  test('an ARIA attribute is written with its dash, which is not a member of the element', () => {
    assert.equal(refusedHostProp(['aria-label', 'aria-hidden', 'data-x'], proto), undefined);
    assert.equal(refusedHostProp(['ariaLabel'], proto), 'ariaLabel');
  });
});

describe('the React versions that write properties on a custom element', () => {
  test('React 19 and later do, React 18 and earlier do not', () => {
    for (const version of ['19.0.0', '19.3.1', '20.1.0', '19.0.0-rc.1', '100.0.0']) {
      assert.equal(reactWritesProperties(version), true, version);
    }
    for (const version of ['18.2.0', '18.3.1', '17.0.2', '16.14.0', '1.0.0']) {
      assert.equal(reactWritesProperties(version), false, version);
    }
  });

  test('a version that does not read as a number is taken as new enough', () => {
    for (const version of ['0.0.0-experimental-abc', '', 'canary', '0.0.0']) {
      assert.equal(reactWritesProperties(version), true, version);
    }
  });
});
