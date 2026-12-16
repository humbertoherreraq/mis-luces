// Mis Luces - parte nativa.
// Muestra la interfaz (carpeta www) y le presta el Bluetooth del iPhone.
// Toda la logica de las luces vive en www/protocols.js y www/index.html.

#import <UIKit/UIKit.h>
#import <WebKit/WebKit.h>
#import <CoreBluetooth/CoreBluetooth.h>

static NSString *const kStoreKey = @"misluces.datos";

static NSString *HexFromData(NSData *data) {
    const unsigned char *bytes = (const unsigned char *)data.bytes;
    NSMutableString *out = [NSMutableString string];
    for (NSUInteger i = 0; i < data.length; i++) {
        [out appendFormat:@"%02x", bytes[i]];
    }
    return out;
}

static NSData *DataFromHex(NSString *hex) {
    NSMutableData *out = [NSMutableData data];
    for (NSUInteger i = 0; i + 1 < hex.length; i += 2) {
        unsigned int value = 0;
        NSScanner *scanner = [NSScanner scannerWithString:[hex substringWithRange:NSMakeRange(i, 2)]];
        if (![scanner scanHexInt:&value]) {
            return nil;
        }
        unsigned char byte = (unsigned char)value;
        [out appendBytes:&byte length:1];
    }
    return out;
}

#pragma mark - Pantalla principal

@interface MainViewController : UIViewController <WKScriptMessageHandler, WKNavigationDelegate,
                                                  CBCentralManagerDelegate, CBPeripheralDelegate>
@property (nonatomic, strong) WKWebView *webView;
@property (nonatomic, strong) CBCentralManager *central;
@property (nonatomic, strong) NSMutableDictionary<NSString *, CBPeripheral *> *peripherals;
@property (nonatomic, strong) NSMutableDictionary<NSString *, NSNumber *> *pendingServices;
@property (nonatomic, strong) NSMutableDictionary<NSString *, NSMutableArray<NSDictionary *> *> *writeQueues;
@property (nonatomic, assign) BOOL wantsScan;
@property (nonatomic, assign) BOOL pageReady;
- (void)appDidEnterBackground;
- (void)appWillEnterForeground;
@end

@implementation MainViewController

- (void)viewDidLoad {
    [super viewDidLoad];
    UIColor *background = [UIColor colorWithRed:0.055 green:0.059 blue:0.071 alpha:1.0];
    self.view.backgroundColor = background;
    self.peripherals = [NSMutableDictionary dictionary];
    self.pendingServices = [NSMutableDictionary dictionary];
    self.writeQueues = [NSMutableDictionary dictionary];

    WKUserContentController *content = [[WKUserContentController alloc] init];
    [content addScriptMessageHandler:self name:@"native"];

    WKWebViewConfiguration *config = [[WKWebViewConfiguration alloc] init];
    config.userContentController = content;

    self.webView = [[WKWebView alloc] initWithFrame:self.view.bounds configuration:config];
    self.webView.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
    self.webView.navigationDelegate = self;
    self.webView.opaque = NO;
    self.webView.backgroundColor = background;
    self.webView.scrollView.backgroundColor = background;
    self.webView.scrollView.contentInsetAdjustmentBehavior = UIScrollViewContentInsetAdjustmentNever;
    [self.view addSubview:self.webView];
    [self loadPage];
}

- (void)loadPage {
    // Los datos guardados (nombres, colores...) se entregan a la pagina antes de que arranque.
    NSString *saved = [[NSUserDefaults standardUserDefaults] stringForKey:kStoreKey];
    NSString *source = [NSString stringWithFormat:@"window.__saved = %@;", [self jsonText:(saved ? saved : @"")]];
    WKUserScript *script = [[WKUserScript alloc] initWithSource:source
                                                  injectionTime:WKUserScriptInjectionTimeAtDocumentStart
                                               forMainFrameOnly:YES];
    WKUserContentController *content = self.webView.configuration.userContentController;
    [content removeAllUserScripts];
    [content addUserScript:script];

    NSURL *folder = [[[NSBundle mainBundle] bundleURL] URLByAppendingPathComponent:@"www" isDirectory:YES];
    NSURL *page = [folder URLByAppendingPathComponent:@"index.html"];
    [self.webView loadFileURL:page allowingReadAccessToURL:folder];
}

- (UIStatusBarStyle)preferredStatusBarStyle {
    return UIStatusBarStyleLightContent;
}

// iOS puede cerrar la pagina por falta de memoria: se vuelve a cargar sola.
- (void)webViewWebContentProcessDidTerminate:(WKWebView *)webView {
    self.pageReady = NO;
    [self loadPage];
}

// La interfaz es local: no se permite navegar fuera de ella.
- (void)webView:(WKWebView *)webView
    decidePolicyForNavigationAction:(WKNavigationAction *)navigationAction
                    decisionHandler:(void (^)(WKNavigationActionPolicy))decisionHandler {
    BOOL local = navigationAction.request.URL.isFileURL;
    decisionHandler(local ? WKNavigationActionPolicyAllow : WKNavigationActionPolicyCancel);
}

#pragma mark Mensajes hacia la pagina

- (NSString *)jsonText:(id)object {
    // Se envuelve en una lista para poder convertir tambien textos sueltos.
    NSData *data = [NSJSONSerialization dataWithJSONObject:@[ object ] options:0 error:nil];
    if (!data) {
        return @"null";
    }
    NSString *text = [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding];
    return [NSString stringWithFormat:@"(%@)[0]", text];
}

- (void)send:(NSDictionary *)event {
    if (!self.pageReady) {
        return;
    }
    NSString *source = [NSString stringWithFormat:@"window.onNative && window.onNative(%@);", [self jsonText:event]];
    [self.webView evaluateJavaScript:source completionHandler:nil];
}

#pragma mark Ordenes desde la pagina

- (void)userContentController:(WKUserContentController *)userContentController
      didReceiveScriptMessage:(WKScriptMessage *)message {
    if (![message.body isKindOfClass:[NSDictionary class]]) {
        return;
    }
    NSDictionary *body = (NSDictionary *)message.body;
    NSString *cmd = [self text:body[@"cmd"]];
    NSString *identifier = [self text:body[@"id"]];

    if ([cmd isEqualToString:@"ready"]) {
        self.pageReady = YES;
        if (self.central) {
            [self sendBluetoothState];
        } else {
            // Al crearlo, iOS pide el permiso de Bluetooth.
            self.central = [[CBCentralManager alloc] initWithDelegate:self queue:nil];
        }
    } else if ([cmd isEqualToString:@"scan"]) {
        self.wantsScan = [body[@"on"] boolValue];
        [self updateScan];
    } else if ([cmd isEqualToString:@"connect"]) {
        [self connectTo:identifier];
    } else if ([cmd isEqualToString:@"disconnect"]) {
        CBPeripheral *peripheral = self.peripherals[identifier];
        if (peripheral && self.central) {
            [self.central cancelPeripheralConnection:peripheral];
        }
    } else if ([cmd isEqualToString:@"write"]) {
        [self queueWrite:body toPeripheral:identifier];
    } else if ([cmd isEqualToString:@"save"]) {
        [[NSUserDefaults standardUserDefaults] setObject:[self text:body[@"data"]] forKey:kStoreKey];
    } else if ([cmd isEqualToString:@"copy"]) {
        [UIPasteboard generalPasteboard].string = [self text:body[@"text"]];
    } else if ([cmd isEqualToString:@"settings"]) {
        NSURL *url = [NSURL URLWithString:UIApplicationOpenSettingsURLString];
        [[UIApplication sharedApplication] openURL:url options:@{} completionHandler:nil];
    } else if ([cmd isEqualToString:@"awake"]) {
        // Mientras la app dibuja un modo, la pantalla no se bloquea sola.
        [UIApplication sharedApplication].idleTimerDisabled = [body[@"on"] boolValue];
    } else if ([cmd isEqualToString:@"haptic"]) {
        UIImpactFeedbackGenerator *generator =
            [[UIImpactFeedbackGenerator alloc] initWithStyle:UIImpactFeedbackStyleLight];
        [generator impactOccurred];
    }
}

- (NSString *)text:(id)value {
    return [value isKindOfClass:[NSString class]] ? (NSString *)value : @"";
}

#pragma mark Bluetooth: estado y busqueda

- (void)sendBluetoothState {
    NSString *state = @"off";
    switch (self.central.state) {
        case CBManagerStatePoweredOn: state = @"on"; break;
        case CBManagerStateUnauthorized: state = @"denied"; break;
        case CBManagerStateUnsupported: state = @"unsupported"; break;
        case CBManagerStateUnknown:
        case CBManagerStateResetting: state = @"wait"; break;
        default: state = @"off"; break;
    }
    [self send:@{ @"ev" : @"state", @"state" : state }];
}

- (void)centralManagerDidUpdateState:(CBCentralManager *)central {
    [self sendBluetoothState];
    [self updateScan];
}

- (void)updateScan {
    if (!self.central || self.central.state != CBManagerStatePoweredOn) {
        return;
    }
    if (self.wantsScan) {
        [self.central scanForPeripheralsWithServices:nil
                                             options:@{ CBCentralManagerScanOptionAllowDuplicatesKey : @YES }];
    } else {
        [self.central stopScan];
    }
}

- (void)centralManager:(CBCentralManager *)central
    didDiscoverPeripheral:(CBPeripheral *)peripheral
        advertisementData:(NSDictionary<NSString *, id> *)advertisementData
                     RSSI:(NSNumber *)RSSI {
    NSString *identifier = peripheral.identifier.UUIDString;
    self.peripherals[identifier] = peripheral;
    NSString *name = advertisementData[CBAdvertisementDataLocalNameKey];
    if (!name.length) {
        name = peripheral.name;
    }
    NSMutableArray<NSString *> *services = [NSMutableArray array];
    for (CBUUID *uuid in advertisementData[CBAdvertisementDataServiceUUIDsKey]) {
        [services addObject:uuid.UUIDString];
    }
    [self send:@{
        @"ev" : @"found", @"id" : identifier, @"name" : (name ? name : @""),
        @"rssi" : RSSI, @"services" : services
    }];
}

#pragma mark Bluetooth: conexion

- (CBPeripheral *)peripheralFor:(NSString *)identifier {
    CBPeripheral *peripheral = self.peripherals[identifier];
    if (peripheral) {
        return peripheral;
    }
    NSUUID *uuid = [[NSUUID alloc] initWithUUIDString:identifier];
    if (!uuid || !self.central) {
        return nil;
    }
    peripheral = [self.central retrievePeripheralsWithIdentifiers:@[ uuid ]].firstObject;
    if (peripheral) {
        self.peripherals[identifier] = peripheral;
    }
    return peripheral;
}

- (void)connectTo:(NSString *)identifier {
    if (!self.central || self.central.state != CBManagerStatePoweredOn) {
        return;
    }
    CBPeripheral *peripheral = [self peripheralFor:identifier];
    if (!peripheral) {
        [self send:@{ @"ev" : @"unknown", @"id" : identifier }];
        return;
    }
    peripheral.delegate = self;
    if (peripheral.state == CBPeripheralStateConnected) {
        [peripheral discoverServices:nil];
    } else {
        // Queda pendiente: si la luz esta apagada o lejos, se conecta sola al aparecer.
        [self.central connectPeripheral:peripheral options:nil];
    }
}

- (void)centralManager:(CBCentralManager *)central didConnectPeripheral:(CBPeripheral *)peripheral {
    peripheral.delegate = self;
    [peripheral discoverServices:nil];
}

- (void)centralManager:(CBCentralManager *)central
    didFailToConnectPeripheral:(CBPeripheral *)peripheral
                         error:(NSError *)error {
    [self lost:peripheral error:error];
}

- (void)centralManager:(CBCentralManager *)central
    didDisconnectPeripheral:(CBPeripheral *)peripheral
                      error:(NSError *)error {
    [self lost:peripheral error:error];
}

- (void)lost:(CBPeripheral *)peripheral error:(NSError *)error {
    NSString *identifier = peripheral.identifier.UUIDString;
    [self.writeQueues removeObjectForKey:identifier];
    [self.pendingServices removeObjectForKey:identifier];
    NSString *reason = error.localizedDescription;
    [self send:@{ @"ev" : @"lost", @"id" : identifier, @"reason" : (reason ? reason : @"") }];
}

- (void)peripheral:(CBPeripheral *)peripheral didDiscoverServices:(NSError *)error {
    NSString *identifier = peripheral.identifier.UUIDString;
    if (error || peripheral.services.count == 0) {
        [self.central cancelPeripheralConnection:peripheral];
        return;
    }
    self.pendingServices[identifier] = @(peripheral.services.count);
    for (CBService *service in peripheral.services) {
        [peripheral discoverCharacteristics:nil forService:service];
    }
}

- (void)peripheral:(CBPeripheral *)peripheral
    didDiscoverCharacteristicsForService:(CBService *)service
                                   error:(NSError *)error {
    NSString *identifier = peripheral.identifier.UUIDString;
    NSInteger left = [self.pendingServices[identifier] integerValue] - 1;
    self.pendingServices[identifier] = @(left);
    if (left != 0) {
        return;
    }
    NSMutableArray<NSDictionary *> *list = [NSMutableArray array];
    for (CBService *item in peripheral.services) {
        for (CBCharacteristic *characteristic in item.characteristics) {
            CBCharacteristicProperties props = characteristic.properties;
            [list addObject:@{
                @"s" : item.UUID.UUIDString, @"c" : characteristic.UUID.UUIDString,
                @"w" : @((props & CBCharacteristicPropertyWrite) != 0),
                @"n" : @((props & CBCharacteristicPropertyWriteWithoutResponse) != 0)
            }];
        }
    }
    [self send:@{ @"ev" : @"ready", @"id" : identifier, @"chars" : list }];
}

#pragma mark Bluetooth: escritura

- (CBCharacteristic *)characteristic:(NSString *)charUuid
                             service:(NSString *)serviceUuid
                                  in:(CBPeripheral *)peripheral {
    for (CBService *service in peripheral.services) {
        if ([service.UUID.UUIDString caseInsensitiveCompare:serviceUuid] != NSOrderedSame) {
            continue;
        }
        for (CBCharacteristic *characteristic in service.characteristics) {
            if ([characteristic.UUID.UUIDString caseInsensitiveCompare:charUuid] == NSOrderedSame) {
                return characteristic;
            }
        }
    }
    return nil;
}

- (void)queueWrite:(NSDictionary *)order toPeripheral:(NSString *)identifier {
    CBPeripheral *peripheral = self.peripherals[identifier];
    if (!peripheral || peripheral.state != CBPeripheralStateConnected) {
        return;
    }
    NSMutableArray<NSDictionary *> *queue = self.writeQueues[identifier];
    if (!queue) {
        queue = [NSMutableArray array];
        self.writeQueues[identifier] = queue;
    }
    [queue addObject:order];
    [self flush:peripheral];
}

- (void)flush:(CBPeripheral *)peripheral {
    NSMutableArray<NSDictionary *> *queue = self.writeQueues[peripheral.identifier.UUIDString];
    while (queue.count > 0) {
        NSDictionary *order = queue.firstObject;
        CBCharacteristic *characteristic = [self characteristic:[self text:order[@"c"]]
                                                        service:[self text:order[@"s"]]
                                                             in:peripheral];
        NSData *data = DataFromHex([self text:order[@"hex"]]);
        if (!characteristic || data.length == 0) {
            [queue removeObjectAtIndex:0];
            continue;
        }
        if (characteristic.properties & CBCharacteristicPropertyWriteWithoutResponse) {
            if (!peripheral.canSendWriteWithoutResponse) {
                return; // Sigue en peripheralIsReadyToSendWriteWithoutResponse:
            }
            [peripheral writeValue:data
                 forCharacteristic:characteristic
                              type:CBCharacteristicWriteWithoutResponse];
        } else {
            [peripheral writeValue:data
                 forCharacteristic:characteristic
                              type:CBCharacteristicWriteWithResponse];
        }
        [queue removeObjectAtIndex:0];
    }
}

- (void)peripheralIsReadyToSendWriteWithoutResponse:(CBPeripheral *)peripheral {
    [self flush:peripheral];
}

- (void)peripheral:(CBPeripheral *)peripheral
    didWriteValueForCharacteristic:(CBCharacteristic *)characteristic
                             error:(NSError *)error {
    if (error) {
        NSLog(@"Mis Luces: error al escribir %@: %@", HexFromData(characteristic.value), error);
    }
}

#pragma mark Segundo plano

// Estas luces aceptan un solo telefono a la vez: al salir se sueltan para otros.
- (void)appDidEnterBackground {
    [self send:@{ @"ev" : @"background" }];
    if (self.central.state == CBManagerStatePoweredOn) {
        [self.central stopScan];
        for (CBPeripheral *peripheral in self.peripherals.allValues) {
            if (peripheral.state != CBPeripheralStateDisconnected) {
                [self.central cancelPeripheralConnection:peripheral];
            }
        }
    }
}

- (void)appWillEnterForeground {
    [self send:@{ @"ev" : @"foreground" }];
    [self updateScan];
}

@end

#pragma mark - Arranque

@interface SceneDelegate : UIResponder <UIWindowSceneDelegate>
@property (nonatomic, strong) UIWindow *window;
@property (nonatomic, strong) MainViewController *controller;
@end

@implementation SceneDelegate

- (void)scene:(UIScene *)scene
    willConnectToSession:(UISceneSession *)session
                 options:(UISceneConnectionOptions *)connectionOptions {
    if (![scene isKindOfClass:[UIWindowScene class]]) {
        return;
    }
    self.controller = [[MainViewController alloc] init];
    self.window = [[UIWindow alloc] initWithWindowScene:(UIWindowScene *)scene];
    self.window.rootViewController = self.controller;
    [self.window makeKeyAndVisible];
}

- (void)sceneDidEnterBackground:(UIScene *)scene {
    [self.controller appDidEnterBackground];
}

- (void)sceneWillEnterForeground:(UIScene *)scene {
    [self.controller appWillEnterForeground];
}

@end

@interface AppDelegate : UIResponder <UIApplicationDelegate>
@end

@implementation AppDelegate

- (BOOL)application:(UIApplication *)application
    didFinishLaunchingWithOptions:(NSDictionary *)launchOptions {
    return YES;
}

- (UISceneConfiguration *)application:(UIApplication *)application
    configurationForConnectingSceneSession:(UISceneSession *)connectingSceneSession
                                   options:(UISceneConnectionOptions *)options {
    UISceneConfiguration *configuration =
        [[UISceneConfiguration alloc] initWithName:@"Principal" sessionRole:connectingSceneSession.role];
    configuration.delegateClass = [SceneDelegate class];
    return configuration;
}

@end

int main(int argc, char *argv[]) {
    @autoreleasepool {
        return UIApplicationMain(argc, argv, nil, NSStringFromClass([AppDelegate class]));
    }
}
