import PhotoSwipeLightbox from 'photoswipe/lightbox';
import 'photoswipe/style.css';

/** Every [data-gallery] becomes a lightbox gallery of its a[data-pswp] links. */
export function initLightbox(): void {
  document.querySelectorAll<HTMLElement>('[data-gallery]').forEach((gallery) => {
    const lightbox = new PhotoSwipeLightbox({
      gallery,
      children: 'a[data-pswp]',
      pswpModule: () => import('photoswipe'),
      bgOpacity: 0.96,
      wheelToZoom: true,
      showHideAnimationType: 'zoom',
      closeTitle: 'Close',
      zoomTitle: 'Zoom',
      arrowPrevTitle: 'Previous image',
      arrowNextTitle: 'Next image',
    });
    lightbox.init();
  });
}
