#import "TouchSynthBridge.h"
#import "TouchSynth.h"

@implementation SaiTouchSynthBridge

+ (void)performTapX:(double)x
                  y:(double)y
           duration:(double)duration
     verboseLogging:(BOOL)verboseLogging
    deliveryOptions:(NSUInteger)deliveryOptions
         completion:(void (^)(BOOL finished))completion {
  TSTouchSynthesizer *synth = [TSTouchSynthesizer sharedSynthesizer];
  synth.verboseLogging = verboseLogging;
  if (deliveryOptions > 0) {
    synth.deliveryOptions = (TSDeliveryOptions)deliveryOptions;
  } else {
    synth.deliveryOptions = TSDeliveryAll;
  }
  [synth tapAtPoint:CGPointMake((CGFloat)x, (CGFloat)y)
           duration:(NSTimeInterval)duration
         completion:^(BOOL finished) {
           if (completion) {
             completion(finished);
           }
         }];
}

+ (NSDictionary<NSString *, NSNumber *> *)runtimeDiagnostics {
  return [TSTouchSynthesizer runtimeDiagnostics];
}

@end
